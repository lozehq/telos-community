import { getRedis } from "@/lib/redis";
import { getDefaultQuotaCredits } from "@/lib/api-config-store";
import { isAdminUserById } from "@/lib/user-store";
import { recordApiCall, getRecentApiCalls } from "@/lib/api-audit-store";
import { recordAccountPlanUsage } from "@/lib/member-plan-store";
import { notifyOnce } from "@/lib/notification-store";
import { isUnlimitedActive } from "@/lib/unlimited-store";

/**
 * Per-user credit quota + usage logging.
 *
 * - `quota:limitCredits:<userId>`  total granted credits (float)
 * - `quota:usedCredits:<userId>`   consumed credits (float, INCRBYFLOAT)
 * - `usage:log:<userId>`           recent usage entries (LPUSH + LTRIM)
 * - `usage:daily:<yyyymmdd>:tokens|:cost`  site-wide daily aggregates
 *
 * Billing uses a reserve → settle flow: a conservative max cost is held before
 * the upstream call (so one request can't overspend and a dropped stream can't
 * be free), then reconciled to the real cost afterwards.
 */

const LIMIT_KEY = (userId: string) => `quota:limitCredits:${userId}`;
const USED_KEY = (userId: string) => `quota:usedCredits:${userId}`;
const LOG_KEY = (userId: string) => `usage:log:${userId}`;
// Split token/cost aggregates so both can be updated with atomic INCRBYFLOAT
// (previously one JSON object mutated via non-atomic get-then-set).
const DAILY_TOKENS_KEY = (day: string) => `usage:daily:${day}:tokens`;
const DAILY_COST_KEY = (day: string) => `usage:daily:${day}:cost`;
// Per-dimension daily aggregates for breakdown charts:
//   usage:daily:<day>:model:<modelId>  -> cost (float)
//   usage:daily:<day>:user:<userId>    -> cost (float)
//   usage:daily:<day>:mtok:<modelId>   -> tokens (float)
const DAILY_MODEL_COST_KEY = (day: string, modelId: string) =>
  `usage:daily:${day}:model:${modelId}`;
const DAILY_USER_COST_KEY = (day: string, userId: string) =>
  `usage:daily:${day}:user:${userId}`;
const DAILY_MODEL_TOKENS_KEY = (day: string, modelId: string) =>
  `usage:daily:${day}:mtok:${modelId}`;
// Per-user daily aggregates so a member's "last 7 days" stats are accurate
// regardless of how many calls exceed the capped rolling log.
//   usage:daily:<day>:utok:<userId>            -> tokens (float)
//   usage:daily:<day>:ucall:<userId>           -> call count (float)
//   usage:daily:<day>:umc:<userId>:<modelId>   -> per-model cost (float)
//   usage:daily:<day>:umt:<userId>:<modelId>   -> per-model tokens (float)
const DAILY_USER_TOKENS_KEY = (day: string, userId: string) =>
  `usage:daily:${day}:utok:${userId}`;
const DAILY_USER_CALLS_KEY = (day: string, userId: string) =>
  `usage:daily:${day}:ucall:${userId}`;
const DAILY_USER_MODEL_COST_KEY = (
  day: string,
  userId: string,
  modelId: string,
) => `usage:daily:${day}:umc:${userId}:${modelId}`;
const DAILY_USER_MODEL_TOKENS_KEY = (
  day: string,
  userId: string,
  modelId: string,
) => `usage:daily:${day}:umt:${userId}:${modelId}`;
// Site-wide operational aggregates for the admin business dashboard:
//   usage:daily:<day>:calls              -> site-wide call count
//   usage:daily:<day>:cached             -> site-wide cached tokens
//   usage:daily:<day>:st:<class>         -> calls by status class (ok/auth/quota/upstream/other)
//   usage:daily:<day>:min|mout|mcached:<modelId>  -> per-model in/out/cache tokens
const DAILY_CALLS_KEY = (day: string) => `usage:daily:${day}:calls`;
const DAILY_CACHED_KEY = (day: string) => `usage:daily:${day}:cached`;
const DAILY_STATUS_KEY = (day: string, statusClass: string) =>
  `usage:daily:${day}:st:${statusClass}`;
const DAILY_MODEL_INPUT_KEY = (day: string, modelId: string) =>
  `usage:daily:${day}:min:${modelId}`;
const DAILY_MODEL_OUTPUT_KEY = (day: string, modelId: string) =>
  `usage:daily:${day}:mout:${modelId}`;
const DAILY_MODEL_CACHED_KEY = (day: string, modelId: string) =>
  `usage:daily:${day}:mcached:${modelId}`;
// One-time marker: the user's audit history has been replayed into the
// per-user daily buckets (so history shows immediately after this feature
// ships).
const USER_DAILY_MIGRATED_KEY = (userId: string) =>
  `usage:uday:migrated:${userId}`;
// Timestamp (ms) marking when live per-user daily token/call increments went
// live. Backfill only replays audited calls from BEFORE this instant; live
// settlement covers everything at/after it — so the two never double-count.
const USER_DAILY_CUTOVER_KEY = "usage:uday:cutover";
// The audit "recent" list is capped at 5000; replay the whole thing.
const AUDIT_BACKFILL_MAX = 5000;
// Per-model hourly call counters: `model:calls:<modelId>` -> { "YYYYMMDDHH": n }
const MODEL_CALLS_KEY = (modelId: string) => `model:calls:${modelId}`;

const USAGE_LOG_MAX = 200;
const HOURS_RETAINED = 24 * 7; // keep 7 days of hourly buckets
// Daily breakdown buckets are kept long enough to power 30-day charts.
const DAILY_BREAKDOWN_TTL_SECONDS = 60 * 60 * 24 * 40;

/**
 * Credit allotment granted to admin accounts on first use. Admins operate and
 * test the relay, so they get a much larger pool than regular members (whose
 * grant comes from the configurable default quota). NOTE: any mailbox listed
 * in ADMIN_EMAILS becomes an admin at registration and receives this grant —
 * keep that allowlist tight.
 */
const ADMIN_QUOTA_CREDITS = 1000;

export type QuotaSnapshot = {
  /** 有效总额度 = 永久基础额度 + 未到期额度包合计。 */
  limitCredits: number;
  /** 永久基础额度(不含任何额度包)。 */
  baseLimitCredits: number;
  usedCredits: number;
  remainingCredits: number;
  /** 未到期额度包合计(含永久包)。 */
  grantCredits: number;
  /** 未到期额度包明细(含每笔已消耗/剩余,按到期时间升序归因)。 */
  grants: CreditGrantInfo[];
};

/* ------------------------------------------------------------------------ */
/* 额度包(兑换码/活动发放的带期限额度)                                       */
/*                                                                            */
/* 模型:每个额度包独立记录 amount/expiresAt;消耗按"到期时间升序"优先扣最快   */
/* 到期的包(永久包最后),已消耗部分统一记在 usedCredits 计数器里。读路径上    */
/* 惰性清扫:发现已到期的包时,把它已消耗的部分从 usedCredits 豁免(这部分价值  */
/* 已被消费),未消耗部分随包一起消失 —— 永久额度不会被过期包"连坐"。          */
/*                                                                            */
/* Redis: quota:grants:<userId> -> JSON 数组 CreditGrant[]                    */
/* ------------------------------------------------------------------------ */

const GRANTS_KEY = (userId: string) => `quota:grants:${userId}`;
/** 单用户额度包数量上限(防御性;正常运营远低于此)。 */
const MAX_ACTIVE_GRANTS = 100;

export type CreditGrant = {
  /** 唯一 id(兑换记录 id),撤销时按它定位。 */
  id: string;
  amount: number;
  /** ms epoch;null = 永久包。 */
  expiresAt: number | null;
  /** 来源标记,如 "redemption"。 */
  source: string;
  createdAt: number;
};

export type CreditGrantInfo = CreditGrant & {
  /** 按到期顺序归因后,该包已消耗的额度。 */
  consumed: number;
  /** 该包剩余可用额度。 */
  remaining: number;
};

function isLiveGrant(grant: CreditGrant, now: number): boolean {
  return (
    Boolean(grant) &&
    typeof grant.amount === "number" &&
    Number.isFinite(grant.amount) &&
    grant.amount > 0 &&
    (grant.expiresAt === null ||
      (typeof grant.expiresAt === "number" && grant.expiresAt > now))
  );
}

/**
 * 按"到期时间升序(null 永久包排最后)"把 used 归因到每个包上:
 * 消耗总是先落在最快到期的包。返回与输入同序的归因结果。
 */
function attributeGrants(
  grants: CreditGrant[],
  used: number,
): CreditGrantInfo[] {
  const order = grants
    .map((grant, index) => ({ grant, index }))
    .sort(
      (a, b) =>
        (a.grant.expiresAt ?? Number.POSITIVE_INFINITY) -
        (b.grant.expiresAt ?? Number.POSITIVE_INFINITY),
    );
  let budget = Math.max(0, used);
  const result: (CreditGrantInfo | null)[] = grants.map(() => null);
  for (const { grant, index } of order) {
    const consumed = Math.min(budget, grant.amount);
    budget -= consumed;
    result[index] = { ...grant, consumed, remaining: grant.amount - consumed };
  }
  return result as CreditGrantInfo[];
}

/**
 * 读取额度包列表,并惰性清扫已到期的包:到期包的已消耗部分从 usedCredits
 * 豁免(返回修正后的 used),未消耗部分随包消失。无到期包时不做任何写操作。
 */
async function sweepExpiredGrants(
  userId: string,
  used: number,
): Promise<{ grants: CreditGrant[]; used: number }> {
  const redis = getRedis();
  const raw = await redis.get<CreditGrant[]>(GRANTS_KEY(userId));
  const grants = Array.isArray(raw) ? raw.filter(Boolean) : [];
  if (grants.length === 0) return { grants: [], used };

  const now = Date.now();
  const active = grants.filter((grant) => isLiveGrant(grant, now));
  if (active.length === grants.length) {
    return { grants, used };
  }

  // 到期包的 expiresAt 全部早于未到期包,因此 used 先归因到它们身上是对的。
  const expired = grants.filter((grant) => !isLiveGrant(grant, now));
  const forgiven = attributeGrants(expired, used).reduce(
    (sum, grant) => sum + grant.consumed,
    0,
  );
  if (active.length === 0) {
    await redis.del(GRANTS_KEY(userId));
  } else {
    await redis.set(GRANTS_KEY(userId), active);
  }
  let adjustedUsed = used;
  if (forgiven > 0) {
    // 相对调整,对并发中的预扣/结算安全。
    adjustedUsed = await redis.incrbyfloat(USED_KEY(userId), -forgiven);
  }
  return { grants: active, used: adjustedUsed };
}

/**
 * 发放一个额度包(兑换码/活动用)。`expiresAt` 为 null 表示永久包。
 * 包在额度池的"总额"侧生效,消耗优先于永久额度被使用。
 */
export async function addCreditGrant(
  userId: string,
  grant: { id: string; amount: number; expiresAt: number | null; source: string },
): Promise<void> {
  if (!Number.isFinite(grant.amount) || grant.amount <= 0) return;
  const redis = getRedis();
  // 确保基础额度已初始化,避免新用户只有包没有基数。
  await ensureUserQuota(userId);
  const usedRaw = await redis.get<number>(USED_KEY(userId));
  const used =
    typeof usedRaw === "number" && Number.isFinite(usedRaw) ? usedRaw : 0;
  const { grants } = await sweepExpiredGrants(userId, used);
  grants.push({
    id: grant.id,
    amount: grant.amount,
    expiresAt: grant.expiresAt,
    source: grant.source,
    createdAt: Date.now(),
  });
  await redis.set(GRANTS_KEY(userId), grants.slice(-MAX_ACTIVE_GRANTS));
}

/**
 * 移除一个额度包(撤销兑换用)。
 * - mode "unused":只收回未消耗部分,已消耗部分豁免(等效于立即到期)。
 * - mode "full":  全额追回 —— 已消耗部分转为欠费留在 usedCredits 里,
 *   用户后续获得的额度会先抵扣这笔欠费。
 * 返回被移除的包;不存在返回 null。
 */
export async function removeCreditGrant(
  userId: string,
  grantId: string,
  mode: "unused" | "full",
): Promise<CreditGrant | null> {
  const redis = getRedis();
  const usedRaw = await redis.get<number>(USED_KEY(userId));
  const used =
    typeof usedRaw === "number" && Number.isFinite(usedRaw) ? usedRaw : 0;
  const { grants, used: sweptUsed } = await sweepExpiredGrants(userId, used);
  const index = grants.findIndex((grant) => grant.id === grantId);
  if (index < 0) return null;
  const attributed = attributeGrants(grants, sweptUsed);
  const target = attributed.find((grant) => grant.id === grantId) ?? null;
  const [removed] = grants.splice(index, 1);
  if (grants.length === 0) {
    await redis.del(GRANTS_KEY(userId));
  } else {
    await redis.set(GRANTS_KEY(userId), grants);
  }
  if (mode === "unused" && target && target.consumed > 0) {
    await redis.incrbyfloat(USED_KEY(userId), -target.consumed);
  }
  return removed;
}

/* ------------------------------------------------------------------------ */
/* 付费额度桶(独立于免费池;消耗优先于免费)                                    */
/*                                                                            */
/* 与免费池同构:单一 paidUsed 计数器 + 额度包按到期归因 + 到期惰性清扫豁免。   */
/* 但键、计数器完全独立,不参与免费池的到期语义 —— 故"付费优先扣"不会误伤免费   */
/* 池里正在过期的额度包。付费包一般为永久(充值余额)。                          */
/*                                                                            */
/* Redis: quota:paidGrants:<userId> -> CreditGrant[];quota:paidUsed:<userId> */
/* ------------------------------------------------------------------------ */

const PAID_GRANTS_KEY = (userId: string) => `quota:paidGrants:${userId}`;
const PAID_USED_KEY = (userId: string) => `quota:paidUsed:${userId}`;

export type PaidQuotaSnapshot = {
  /** 付费额度总额(未到期包合计)。 */
  paidLimitCredits: number;
  /** 付费额度已消耗。 */
  paidUsedCredits: number;
  /** 付费额度剩余。 */
  paidRemainingCredits: number;
  /** 付费额度包明细(按到期归因)。 */
  grants: CreditGrantInfo[];
};

/** 付费桶专用到期清扫(镜像 sweepExpiredGrants,用付费键)。 */
async function sweepExpiredPaidGrants(
  userId: string,
  used: number,
): Promise<{ grants: CreditGrant[]; used: number }> {
  const redis = getRedis();
  const raw = await redis.get<CreditGrant[]>(PAID_GRANTS_KEY(userId));
  const grants = Array.isArray(raw) ? raw.filter(Boolean) : [];
  if (grants.length === 0) return { grants: [], used };

  const now = Date.now();
  const active = grants.filter((grant) => isLiveGrant(grant, now));
  if (active.length === grants.length) {
    return { grants, used };
  }
  const expired = grants.filter((grant) => !isLiveGrant(grant, now));
  const forgiven = attributeGrants(expired, used).reduce(
    (sum, grant) => sum + grant.consumed,
    0,
  );
  if (active.length === 0) {
    await redis.del(PAID_GRANTS_KEY(userId));
  } else {
    await redis.set(PAID_GRANTS_KEY(userId), active);
  }
  let adjustedUsed = used;
  if (forgiven > 0) {
    adjustedUsed = await redis.incrbyfloat(PAID_USED_KEY(userId), -forgiven);
  }
  return { grants: active, used: adjustedUsed };
}

/** 读取付费额度快照(含到期清扫与按包归因)。 */
export async function getPaidQuota(userId: string): Promise<PaidQuotaSnapshot> {
  const redis = getRedis();
  const usedRaw = await redis.get<number>(PAID_USED_KEY(userId));
  const usedBefore =
    typeof usedRaw === "number" && Number.isFinite(usedRaw) ? usedRaw : 0;
  const { grants, used } = await sweepExpiredPaidGrants(userId, usedBefore);
  const paidLimit = grants.reduce((sum, grant) => sum + grant.amount, 0);
  const remaining = Math.max(0, paidLimit - used);
  return {
    paidLimitCredits: paidLimit,
    paidUsedCredits: used,
    paidRemainingCredits: remaining,
    grants: attributeGrants(grants, used),
  };
}

/** 发放一个付费额度包(付费兑换码用)。expiresAt=null 表示永久。 */
export async function addPaidCreditGrant(
  userId: string,
  grant: { id: string; amount: number; expiresAt: number | null; source: string },
): Promise<void> {
  if (!Number.isFinite(grant.amount) || grant.amount <= 0) return;
  const redis = getRedis();
  const usedRaw = await redis.get<number>(PAID_USED_KEY(userId));
  const used =
    typeof usedRaw === "number" && Number.isFinite(usedRaw) ? usedRaw : 0;
  const { grants } = await sweepExpiredPaidGrants(userId, used);
  grants.push({
    id: grant.id,
    amount: grant.amount,
    expiresAt: grant.expiresAt,
    source: grant.source,
    createdAt: Date.now(),
  });
  await redis.set(PAID_GRANTS_KEY(userId), grants.slice(-MAX_ACTIVE_GRANTS));
}

/** 移除一个付费额度包(撤销付费兑换用)。语义同 removeCreditGrant。 */
export async function removePaidCreditGrant(
  userId: string,
  grantId: string,
  mode: "unused" | "full",
): Promise<CreditGrant | null> {
  const redis = getRedis();
  const usedRaw = await redis.get<number>(PAID_USED_KEY(userId));
  const used =
    typeof usedRaw === "number" && Number.isFinite(usedRaw) ? usedRaw : 0;
  const { grants, used: sweptUsed } = await sweepExpiredPaidGrants(userId, used);
  const index = grants.findIndex((grant) => grant.id === grantId);
  if (index < 0) return null;
  const attributed = attributeGrants(grants, sweptUsed);
  const target = attributed.find((grant) => grant.id === grantId) ?? null;
  const [removed] = grants.splice(index, 1);
  if (grants.length === 0) {
    await redis.del(PAID_GRANTS_KEY(userId));
  } else {
    await redis.set(PAID_GRANTS_KEY(userId), grants);
  }
  if (mode === "unused" && target && target.consumed > 0) {
    await redis.incrbyfloat(PAID_USED_KEY(userId), -target.consumed);
  }
  return removed;
}

/** 在付费桶预扣 holdCredits(付费优先);返回实际预扣额。 */
export async function reservePaidCredits(
  userId: string,
  holdCredits: number,
): Promise<number> {
  const redis = getRedis();
  const reserved =
    Number.isFinite(holdCredits) && holdCredits > 0 ? holdCredits : 0;
  if (reserved > 0) {
    await redis.incrbyfloat(PAID_USED_KEY(userId), reserved);
  }
  return reserved;
}

export type UsageLogEntry = {
  ts: number;
  model: string;
  endpoint: "anthropic" | "openai";
  inputTokens: number;
  outputTokens: number;
  /**
   * ALL tokens processed: input + output + cached. This is the volume metric
   * shown to users (matching what tools like Claude Code report). Billing does
   * NOT use this field — cost is priced from the input/output/cache components
   * separately, so including cache here never double-charges.
   */
  totalTokens: number;
  /**
   * Cache-read/creation input tokens (Anthropic prompt caching). Charged in
   * `cost` at the model's cache price, and included in `totalTokens`.
   * Optional: entries logged before this field existed simply omit it —
   * treat missing as 0.
   */
  cachedTokens?: number;
  cost: number;
  // Audit context (optional; present for real relay calls). Lets the admin
  // audit view attribute each call to an API key and a real client IP.
  keyId?: string;
  keyPrefix?: string;
  ip?: string;
  /** 上游 HTTP 状态码(200/429/500…),排障用。 */
  status?: number;
  /** 总耗时 ms(从转发开始到结算)。 */
  latencyMs?: number;
  /** 首字耗时 ms(流式:首个数据块到达时间)。 */
  ttftMs?: number;
  /** 上游错误信息(失败时摘录,便于后台排障,无需登服务器看日志)。 */
  error?: string;
  /** 客户端应用(从 User-Agent 识别,如 Claude Code / Codex)。 */
  app?: string;
  /** 结算时真实生效的账号/密钥倍率。 */
  usageRate?: number;
  /** 结算时价格中包含的平台倍率(挂牌价 ÷ 基准价)。 */
  priceMultiplier?: number;
  /** 本次扣费按额度来源拆分:付费 / 免费 / 会员套餐(周期)。 */
  paidCredits?: number;
  freeCredits?: number;
  planCredits?: number;
};

/**
 * How a held reservation should be reconciled:
 * - "metered":   charge the real measured cost (refund the rest of the hold)
 * - "unmetered": request succeeded but usage is unknown — keep the hold as the
 *                charge (anti-abuse: a dropped stream is not free)
 * - "failed":    upstream never produced a billable response — refund fully
 */
export type SettlementOutcome = "metered" | "unmetered" | "failed";

export type ReservationResult = {
  ok: boolean;
  reservedCredits: number;
  snapshot: QuotaSnapshot;
};

/** 状态码归类:2xx=ok,401/403=auth,402/429=quota,5xx=upstream,其余=other。 */
function statusClassOf(
  status: number | undefined,
  outcome: SettlementOutcome,
): string {
  if (typeof status === "number" && Number.isFinite(status)) {
    if (status >= 200 && status < 300) return "ok";
    if (status === 401 || status === 403) return "auth";
    if (status === 402 || status === 429) return "quota";
    if (status >= 500) return "upstream";
    return "other";
  }
  return outcome === "failed" ? "upstream" : "ok";
}

/** Request counts for a model across recent time windows. */
export type ModelCallStats = {
  lastHour: number;
  last24h: number;
  last7d: number;
};

type HourlyBuckets = Record<string, number>;

function todayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

/** UTC hour bucket key, e.g. "2026080615". */
function hourKey(date = new Date()): string {
  return date.toISOString().slice(0, 13).replace(/[-T]/g, "");
}

/** Hour bucket keys for the most recent `count` hours (including current). */
function recentHourKeys(count: number, now = new Date()): string[] {
  const keys: string[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    keys.push(hourKey(new Date(now.getTime() - offset * 3600_000)));
  }
  return keys;
}

function sumBuckets(buckets: HourlyBuckets, keys: string[]): number {
  return keys.reduce((total, key) => total + (buckets[key] ?? 0), 0);
}

/**
 * Ensure the user has a credit limit set, and return it.
 *
 * Admins are guaranteed at least {@link ADMIN_QUOTA_CREDITS}: a new admin is
 * granted 1000 on first use, and an existing admin whose stored limit is below
 * 1000 (e.g. granted before this rule) is topped up on the next read. An
 * intentionally higher admin limit is never reduced. Regular members are
 * granted the configurable default quota on first use and left untouched after.
 */
export async function ensureUserQuota(userId: string): Promise<number> {
  const redis = getRedis();
  const existing = await redis.get<number>(LIMIT_KEY(userId));
  const hasExistingLimit =
    typeof existing === "number" && Number.isFinite(existing);

  if (await isAdminUserById(userId)) {
    const adminLimit = hasExistingLimit
      ? Math.max(existing, ADMIN_QUOTA_CREDITS)
      : ADMIN_QUOTA_CREDITS;
    if (!hasExistingLimit || adminLimit !== existing) {
      await redis.set(LIMIT_KEY(userId), adminLimit);
    }
    return adminLimit;
  }

  if (hasExistingLimit) {
    return existing;
  }
  const defaultQuota = await getDefaultQuotaCredits();
  await redis.set(LIMIT_KEY(userId), defaultQuota);
  return defaultQuota;
}

export async function getQuota(userId: string): Promise<QuotaSnapshot> {
  const redis = getRedis();
  const baseLimit = await ensureUserQuota(userId);
  const usedRaw = await redis.get<number>(USED_KEY(userId));
  const usedBefore =
    typeof usedRaw === "number" && Number.isFinite(usedRaw) ? usedRaw : 0;
  // 惰性清扫到期额度包;used 可能被豁免修正。
  const { grants, used } = await sweepExpiredGrants(userId, usedBefore);
  const grantCredits = grants.reduce((sum, grant) => sum + grant.amount, 0);
  const limit = baseLimit + grantCredits;
  const remaining = Math.max(0, limit - used);
  return {
    limitCredits: limit,
    baseLimitCredits: baseLimit,
    usedCredits: used,
    remainingCredits: remaining,
    grantCredits,
    grants: attributeGrants(grants, used),
  };
}

export async function hasRemainingCredits(userId: string): Promise<boolean> {
  const { remainingCredits } = await getQuota(userId);
  return remainingCredits > 0;
}

/**
 * Set a user's total credit limit (admin action).
 */
export async function setUserQuotaLimit(
  userId: string,
  limitCredits: number,
): Promise<number> {
  const redis = getRedis();
  const safe =
    Number.isFinite(limitCredits) && limitCredits >= 0 ? limitCredits : 0;
  await redis.set(LIMIT_KEY(userId), safe);
  return safe;
}

/**
 * Hold `holdCredits` against the FREE credit pool up-front (an atomic
 * INCRBYFLOAT, so concurrent requests each pass the balance check at most once,
 * bounding overspend to roughly one in-flight request).
 *
 * The caller (api-auth) is responsible for the combined free+plan admission
 * check and for capping `holdCredits` to the free-pool headroom; this function
 * just performs the hold and always succeeds (a 0 hold means the call is
 * expected to be covered entirely by the membership plan at settlement).
 */
export async function reserveCredits(
  userId: string,
  holdCredits: number,
): Promise<ReservationResult> {
  const redis = getRedis();
  const snapshot = await getQuota(userId);
  const reservedCredits =
    Number.isFinite(holdCredits) && holdCredits > 0 ? holdCredits : 0;
  if (reservedCredits > 0) {
    await redis.incrbyfloat(USED_KEY(userId), reservedCredits);
  }
  return { ok: true, reservedCredits, snapshot };
}

/**
 * Reconcile a previously-held reservation against the actual outcome: adjust
 * used credits by the delta, then (unless the request failed) append the usage
 * log entry and bump the site-wide daily + per-model aggregates.
 */
export async function settleReservation(
  userId: string,
  reservedCredits: number,
  entry: UsageLogEntry,
  outcome: SettlementOutcome,
  reservedPaid = 0,
): Promise<void> {
  const redis = getRedis();
  try {
    const actualCost =
      Number.isFinite(entry.cost) && entry.cost > 0 ? entry.cost : 0;

    let finalCharge: number;
    if (outcome === "failed") {
      finalCharge = 0;
    } else if (outcome === "unmetered") {
      // Keep the ENTIRE pre-authorization (free + paid holds) as the charge:
      // a dropped/unmetered stream must not be free. Charging only the free
      // hold refunded the whole paid hold — unmetered calls were free for
      // paid-bucket accounts.
      finalCharge = Math.max(reservedCredits + reservedPaid, 0);
    } else {
      finalCharge = actualCost;
    }

    // Two independent credit pools, charged FREE-FIRST:
    //   1. The free quota pool (quota:usedCredits) absorbs the charge up to the
    //      capacity it had when the call started.
    //   2. Only the overflow falls to the member-plan pool (periodic windows).
    // The reservation was held against the free pool up-front, so we reconcile
    // the free pool by (freeShare - reservedCredits) and separately accumulate
    // the overflow into the plan windows.
    // 无限额度体验卡生效中:不动任何额度池 —— 预扣全退、套餐不计,
    // 但用量/成本统计照常记录(经营大盘需要看到活动的真实消耗)。
    // 管理员不在此豁免:管理员正常消耗额度,仅速度类限制被豁免(api-auth)。
    const unlimitedActive =
      finalCharge > 0 && (await isUnlimitedActive(userId));

    // 付费优先:付费桶 → 免费池 → 会员套餐(周期)。
    let paidShare = 0;
    if (finalCharge > 0 && !unlimitedActive) {
      const paid = await getPaidQuota(userId);
      // paidUsedCredits 仍含本次付费预扣;回退它以还原调用开始时的付费余额。
      const paidUsedBefore = paid.paidUsedCredits - reservedPaid;
      const paidRemainingBefore = Math.max(
        0,
        paid.paidLimitCredits - paidUsedBefore,
      );
      paidShare = Math.min(finalCharge, paidRemainingBefore);
    }

    let freeShare = 0;
    if (finalCharge > 0 && !unlimitedActive) {
      const snapshot = await getQuota(userId);
      // usedCredits still includes this call's hold; back it out to recover the
      // free-pool headroom that existed when the call started.
      const usedBefore = snapshot.usedCredits - reservedCredits;
      const freeRemainingBefore = Math.max(
        0,
        snapshot.limitCredits - usedBefore,
      );
      freeShare = Math.min(finalCharge - paidShare, freeRemainingBefore);
    }
    const planShare = unlimitedActive
      ? 0
      : finalCharge - paidShare - freeShare;

    // 付费桶回冲:结算份额 − 预扣。
    const paidDelta = unlimitedActive
      ? -reservedPaid
      : paidShare - reservedPaid;
    if (paidDelta !== 0) {
      await redis.incrbyfloat(PAID_USED_KEY(userId), paidDelta);
    }
    const delta = unlimitedActive
      ? -reservedCredits
      : freeShare - reservedCredits;
    if (delta !== 0) {
      await redis.incrbyfloat(USED_KEY(userId), delta);
    }

    // 免费额度告警:耗尽(7 天去重)或低于 10%(24h 去重)时通知用户。
    // Best-effort,绝不阻塞结算。
    if (finalCharge > 0 && !unlimitedActive) {
      try {
        const after = await getQuota(userId);
        if (after.remainingCredits <= 0) {
          await notifyOnce(userId, "quota-exhausted", 7 * 24 * 3600, {
            type: "quota",
            title: "免费额度已用完",
            body: "你的免费额度已耗尽,后续调用将消耗会员套餐周期额度;套餐也用完后调用会被拒绝。",
            href: "/account",
          });
        } else if (
          after.limitCredits > 0 &&
          after.remainingCredits <= after.limitCredits * 0.1
        ) {
          await notifyOnce(userId, "quota-low", 24 * 3600, {
            type: "quota",
            title: "免费额度即将用完",
            body: `你的免费额度只剩 ${Math.round(after.remainingCredits)} credits(不足 10%),请合理安排用量。`,
            href: "/account",
          });
        }
      } catch {
        // 通知失败不影响结算
      }
    }

    // Account-level membership plan ("会员套餐"): only the portion that exceeded
    // the free pool lands here. Best-effort; never blocks settlement.
    if (planShare > 0) {
      await recordAccountPlanUsage(userId, planShare);
    }

    const day = todayKey();
    // 状态码分布:成功与失败调用都计数(经营大盘的质量看板需要看到 5xx/429)。
    await bumpDaily(DAILY_STATUS_KEY(day, statusClassOf(entry.status, outcome)), 1);

    if (outcome === "failed") {
      // Nothing was consumed; don't pollute usage logs or cost aggregates.
      return;
    }

    const loggedEntry: UsageLogEntry = {
      ...entry,
      cost: finalCharge,
      paidCredits: paidShare,
      freeCredits: freeShare,
      planCredits: planShare,
    };
    await redis.lpush(LOG_KEY(userId), loggedEntry);
    await redis.ltrim(LOG_KEY(userId), 0, USAGE_LOG_MAX - 1);

    if (entry.totalTokens > 0) {
      await redis.incrbyfloat(DAILY_TOKENS_KEY(day), entry.totalTokens);
      await bumpDaily(DAILY_MODEL_TOKENS_KEY(day, entry.model), entry.totalTokens);
      await bumpDaily(DAILY_USER_TOKENS_KEY(day, userId), entry.totalTokens);
      await bumpDaily(
        DAILY_USER_MODEL_TOKENS_KEY(day, userId, entry.model),
        entry.totalTokens,
      );
      // Per-model input/output/cache split for margin + cache-savings stats.
      await bumpDaily(DAILY_MODEL_INPUT_KEY(day, entry.model), entry.inputTokens);
      await bumpDaily(DAILY_MODEL_OUTPUT_KEY(day, entry.model), entry.outputTokens);
      if (entry.cachedTokens && entry.cachedTokens > 0) {
        await bumpDaily(DAILY_MODEL_CACHED_KEY(day, entry.model), entry.cachedTokens);
        await bumpDaily(DAILY_CACHED_KEY(day), entry.cachedTokens);
      }
    }
    if (finalCharge > 0) {
      await redis.incrbyfloat(DAILY_COST_KEY(day), finalCharge);
      await bumpDaily(DAILY_MODEL_COST_KEY(day, entry.model), finalCharge);
      await bumpDaily(DAILY_USER_COST_KEY(day, userId), finalCharge);
      await bumpDaily(
        DAILY_USER_MODEL_COST_KEY(day, userId, entry.model),
        finalCharge,
      );
    }
    // Every settled call counts toward the per-user daily call total, even a
    // zero-cost / zero-token one, so "近 7 日调用" reflects real volume.
    await bumpDaily(DAILY_USER_CALLS_KEY(day, userId), 1);
    await bumpDaily(DAILY_CALLS_KEY(day), 1);

    await bumpModelCall(entry.model);

    // Audit trail: attribute this call to its API key + real client IP so the
    // admin can see which key from which IP used which model, how many times,
    // and how much it cost. Best-effort; never blocks settlement.
    await recordApiCall({
      ts: entry.ts,
      keyId: entry.keyId ?? "",
      keyPrefix: entry.keyPrefix ?? "",
      userId,
      ip: entry.ip ?? "unknown",
      model: entry.model,
      endpoint: entry.endpoint,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      totalTokens: entry.totalTokens,
      cachedTokens: entry.cachedTokens ?? 0,
      cost: finalCharge,
      status: entry.status,
      latencyMs: entry.latencyMs,
      ttftMs: entry.ttftMs,
      error: entry.error,
      app: entry.app,
      usageRate: entry.usageRate,
      priceMultiplier: entry.priceMultiplier,
      paidCredits: paidShare,
      freeCredits: freeShare,
      planCredits: planShare,
    });
  } catch (error) {
    console.warn("[quota-store] settleReservation failed", error);
  }
}

/**
 * Increment the current hour's call counter for a model, trimming buckets
 * older than the retention window.
 */
async function bumpModelCall(modelId: string): Promise<void> {
  const redis = getRedis();
  const key = MODEL_CALLS_KEY(modelId);
  const buckets = (await redis.get<HourlyBuckets>(key)) ?? {};
  const current = hourKey();
  buckets[current] = (buckets[current] ?? 0) + 1;

  // Keep only the most recent HOURS_RETAINED buckets.
  const keep = new Set(recentHourKeys(HOURS_RETAINED));
  const trimmed: HourlyBuckets = {};
  for (const [bucketKey, count] of Object.entries(buckets)) {
    if (keep.has(bucketKey)) {
      trimmed[bucketKey] = count;
    }
  }
  await redis.set(key, trimmed);
}

export async function getModelCallStats(
  modelId: string,
): Promise<ModelCallStats> {
  const redis = getRedis();
  const buckets = (await redis.get<HourlyBuckets>(MODEL_CALLS_KEY(modelId))) ?? {};
  const now = new Date();
  return {
    lastHour: sumBuckets(buckets, recentHourKeys(1, now)),
    last24h: sumBuckets(buckets, recentHourKeys(24, now)),
    last7d: sumBuckets(buckets, recentHourKeys(HOURS_RETAINED, now)),
  };
}

export async function getModelCallStatsMap(
  modelIds: string[],
): Promise<Record<string, ModelCallStats>> {
  const entries = await Promise.all(
    modelIds.map(async (modelId) => {
      const stats = await getModelCallStats(modelId);
      return [modelId, stats] as const;
    }),
  );
  return Object.fromEntries(entries);
}

export async function getUsageLog(
  userId: string,
  limit = 50,
): Promise<UsageLogEntry[]> {
  const redis = getRedis();
  const entries = await redis.lrange<UsageLogEntry>(
    LOG_KEY(userId),
    0,
    Math.max(0, limit - 1),
  );
  return Array.isArray(entries) ? entries : [];
}

export async function getDailyUsage(
  date = new Date(),
): Promise<{ tokens: number; cost: number }> {
  const redis = getRedis();
  const day = todayKey(date);
  const [tokensRaw, costRaw] = await Promise.all([
    redis.get<number>(DAILY_TOKENS_KEY(day)),
    redis.get<number>(DAILY_COST_KEY(day)),
  ]);
  return {
    tokens:
      typeof tokensRaw === "number" && Number.isFinite(tokensRaw)
        ? tokensRaw
        : 0,
    cost:
      typeof costRaw === "number" && Number.isFinite(costRaw) ? costRaw : 0,
  };
}

/**
 * Increment a daily breakdown counter and attach a retention TTL so buckets
 * self-expire after the chart window. TTL is set on every write (cheap) so a
 * key created before this rule still gets one.
 */
async function bumpDaily(key: string, amount: number): Promise<void> {
  const redis = getRedis();
  await redis.incrbyfloat(key, amount);
  await redis.expire(key, DAILY_BREAKDOWN_TTL_SECONDS).catch(() => {});
}

function toFiniteNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Day keys (yyyymmdd) for the most recent `days` days, oldest first. */
function recentDayKeys(days: number, now = new Date()): string[] {
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    keys.push(todayKey(new Date(now.getTime() - offset * 86400_000)));
  }
  return keys;
}

function dayLabel(day: string): string {
  // "20260812" -> "08-12"
  return `${day.slice(4, 6)}-${day.slice(6, 8)}`;
}

export type UsageTimeseriesPoint = {
  day: string;
  label: string;
  tokens: number;
  cost: number;
};

/** Site-wide token + cost totals per day for the last `days` days. */
export async function getUsageTimeseries(
  days = 7,
): Promise<UsageTimeseriesPoint[]> {
  const redis = getRedis();
  const dayKeys = recentDayKeys(days);
  const points = await Promise.all(
    dayKeys.map(async (day) => {
      const [tokensRaw, costRaw] = await Promise.all([
        redis.get<number>(DAILY_TOKENS_KEY(day)),
        redis.get<number>(DAILY_COST_KEY(day)),
      ]);
      return {
        day,
        label: dayLabel(day),
        tokens: toFiniteNumber(tokensRaw),
        cost: toFiniteNumber(costRaw),
      };
    }),
  );
  return points;
}

export type CostBreakdownItem = {
  id: string;
  cost: number;
  tokens: number;
};

/* ------------------------------------------------------------------------ */
/* 经营大盘聚合(状态码分布 / 缓存与模型 token 拆解)                          */
/* ------------------------------------------------------------------------ */

export type SiteDailyStats = {
  day: string;
  label: string;
  calls: number;
  tokens: number;
  cost: number;
  cached: number;
  /** 状态码分布:ok / auth / quota / upstream / other。 */
  status: Record<string, number>;
};

const STATUS_CLASSES = ["ok", "auth", "quota", "upstream", "other"] as const;

/** 全站每日 调用/Token/消耗/缓存/状态码分布(经营大盘用,最近 days 天)。 */
export async function getSiteDailyStats(days = 7): Promise<SiteDailyStats[]> {
  const redis = getRedis();
  const dayKeys = recentDayKeys(days);
  return Promise.all(
    dayKeys.map(async (day) => {
      const [callsRaw, tokensRaw, costRaw, cachedRaw, ...statusRaw] =
        await Promise.all([
          redis.get<number>(DAILY_CALLS_KEY(day)),
          redis.get<number>(DAILY_TOKENS_KEY(day)),
          redis.get<number>(DAILY_COST_KEY(day)),
          redis.get<number>(DAILY_CACHED_KEY(day)),
          ...STATUS_CLASSES.map((cls) =>
            redis.get<number>(DAILY_STATUS_KEY(day, cls)),
          ),
        ]);
      const status: Record<string, number> = {};
      STATUS_CLASSES.forEach((cls, index) => {
        status[cls] = toFiniteNumber(statusRaw[index]);
      });
      return {
        day,
        label: dayLabel(day),
        calls: toFiniteNumber(callsRaw),
        tokens: toFiniteNumber(tokensRaw),
        cost: toFiniteNumber(costRaw),
        cached: toFiniteNumber(cachedRaw),
        status,
      };
    }),
  );
}

export type SiteModelDailyUsage = {
  id: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cost: number;
};

/** 指定日期的 per-model 输入/输出/缓存 token + 扣费(毛利率与缓存节省计算用)。 */
export async function getSiteModelDailyUsage(
  modelIds: string[],
  date = new Date(),
): Promise<SiteModelDailyUsage[]> {
  const redis = getRedis();
  const day = todayKey(date);
  return Promise.all(
    modelIds.map(async (modelId) => {
      const [inRaw, outRaw, cachedRaw, costRaw] = await Promise.all([
        redis.get<number>(DAILY_MODEL_INPUT_KEY(day, modelId)),
        redis.get<number>(DAILY_MODEL_OUTPUT_KEY(day, modelId)),
        redis.get<number>(DAILY_MODEL_CACHED_KEY(day, modelId)),
        redis.get<number>(DAILY_MODEL_COST_KEY(day, modelId)),
      ]);
      return {
        id: modelId,
        inputTokens: toFiniteNumber(inRaw),
        outputTokens: toFiniteNumber(outRaw),
        cachedTokens: toFiniteNumber(cachedRaw),
        cost: toFiniteNumber(costRaw),
      };
    }),
  );
}

/**
 * Cost/token totals grouped by model across the last `days` days, sorted by
 * cost descending. Reads the per-day per-model buckets written at settle time.
 */
export async function getCostBreakdownByModel(
  modelIds: string[],
  days = 7,
): Promise<CostBreakdownItem[]> {
  const redis = getRedis();
  const dayKeys = recentDayKeys(days);
  const items = await Promise.all(
    modelIds.map(async (modelId) => {
      let cost = 0;
      let tokens = 0;
      for (const day of dayKeys) {
        const [costRaw, tokensRaw] = await Promise.all([
          redis.get<number>(DAILY_MODEL_COST_KEY(day, modelId)),
          redis.get<number>(DAILY_MODEL_TOKENS_KEY(day, modelId)),
        ]);
        cost += toFiniteNumber(costRaw);
        tokens += toFiniteNumber(tokensRaw);
      }
      return { id: modelId, cost, tokens };
    }),
  );
  return items
    .filter((item) => item.cost > 0 || item.tokens > 0)
    .sort((a, b) => b.cost - a.cost);
}

export type ModelTokenRankEntry = {
  modelId: string;
  /** 本期 token 总量。 */
  tokens: number;
  /** 上一等长窗口的 token 总量(趋势对比基线)。 */
  prevTokens: number;
  /** 趋势百分比(本期 vs 上期);null = 上期无消耗(新上榜)。 */
  trendPct: number | null;
};

/**
 * 模型 token 消耗排行榜(模型广场「本站消耗」):统计每个模型最近 days 天
 * (本期)与再往前 days 天(上期)的 token 总量,按本期降序,仅纳入本期
 * 有消耗的模型。数据来自结算时写入的 usage:daily:<day>:mtok:<modelId> 桶
 * (保留 40 天,7/30 天窗口都安全)。
 */
export async function getModelTokenLeaderboard(
  modelIds: string[],
  days = 7,
): Promise<ModelTokenRankEntry[]> {
  const redis = getRedis();
  const now = new Date();
  const currentDays = recentDayKeys(days, now);
  const previousDays = recentDayKeys(
    days,
    new Date(now.getTime() - days * 86400_000),
  );
  const entries = await Promise.all(
    modelIds.map(async (modelId) => {
      let tokens = 0;
      let prevTokens = 0;
      for (const day of currentDays) {
        tokens += toFiniteNumber(
          await redis.get<number>(DAILY_MODEL_TOKENS_KEY(day, modelId)),
        );
      }
      for (const day of previousDays) {
        prevTokens += toFiniteNumber(
          await redis.get<number>(DAILY_MODEL_TOKENS_KEY(day, modelId)),
        );
      }
      const trendPct =
        prevTokens > 0 ? ((tokens - prevTokens) / prevTokens) * 100 : null;
      return { modelId, tokens, prevTokens, trendPct };
    }),
  );
  return entries
    .filter((entry) => entry.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
}

/**
 * Cost totals grouped by user across the last `days` days, sorted descending.
 * Caller maps user ids to display names/emails.
 */
export async function getCostBreakdownByUser(
  userIds: string[],
  days = 7,
): Promise<CostBreakdownItem[]> {
  const redis = getRedis();
  const dayKeys = recentDayKeys(days);
  const items = await Promise.all(
    userIds.map(async (userId) => {
      let cost = 0;
      for (const day of dayKeys) {
        const costRaw = await redis.get<number>(DAILY_USER_COST_KEY(day, userId));
        cost += toFiniteNumber(costRaw);
      }
      return { id: userId, cost, tokens: 0 };
    }),
  );
  return items.filter((item) => item.cost > 0).sort((a, b) => b.cost - a.cost);
}

export type UserUsagePoint = {
  day: string;
  label: string;
  tokens: number;
  cost: number;
  calls: number;
};

/**
 * Replay the user's audit history into the per-user daily buckets once, so the
 * dashboard shows real history the first time it loads after this feature
 * ships. The audit "recent" list retains far more calls than the capped usage
 * log, so it seeds a much more complete 7-day view. Cost is NOT backfilled
 * here (the per-user daily cost key already has full history from settlement);
 * only tokens, calls and the per-model breakdown — which are new — are seeded.
 *
 * Only calls from BEFORE the cutover instant are replayed; live settlement
 * increments cover everything at/after it, so the two never double-count.
 * Guarded by a marker so it runs at most once per user.
 */
async function backfillUserDailyFromAudit(userId: string): Promise<void> {
  const redis = getRedis();
  const migrated = await redis.get<number>(USER_DAILY_MIGRATED_KEY(userId));
  if (migrated) return;
  // Claim the marker up front so concurrent reads don't replay twice.
  await redis.set(USER_DAILY_MIGRATED_KEY(userId), Date.now(), {
    ex: DAILY_BREAKDOWN_TTL_SECONDS,
  });
  try {
    const cutover = toFiniteNumber(await redis.get<number>(USER_DAILY_CUTOVER_KEY)) || Date.now();
    const minTs = Date.now() - 8 * 86400_000;
    const calls = await getRecentApiCalls(AUDIT_BACKFILL_MAX);
    for (const call of calls) {
      if (!call || call.userId !== userId) continue;
      if (typeof call.ts !== "number" || call.ts < minTs || call.ts >= cutover) {
        continue;
      }
      const day = todayKey(new Date(call.ts));
      const tokens = toFiniteNumber(call.totalTokens);
      const cost = toFiniteNumber(call.cost);
      if (tokens > 0) {
        await bumpDaily(DAILY_USER_TOKENS_KEY(day, userId), tokens);
        await bumpDaily(DAILY_USER_MODEL_TOKENS_KEY(day, userId, call.model), tokens);
      }
      if (cost > 0) {
        await bumpDaily(DAILY_USER_MODEL_COST_KEY(day, userId, call.model), cost);
      }
      await bumpDaily(DAILY_USER_CALLS_KEY(day, userId), 1);
    }
  } catch (error) {
    console.warn("[quota-store] backfillUserDailyFromAudit failed", error);
  }
}

/**
 * Per-user token / cost / call totals for each of the last `days` days
 * (oldest first). Accurate regardless of call volume: reads the per-user daily
 * aggregate keys rather than reconstructing from the capped rolling log.
 */
export async function getUserDailyUsage(
  userId: string,
  days = 7,
): Promise<UserUsagePoint[]> {
  await backfillUserDailyFromAudit(userId);
  const redis = getRedis();
  const dayKeys = recentDayKeys(days);
  return Promise.all(
    dayKeys.map(async (day) => {
      const [tokensRaw, costRaw, callsRaw] = await Promise.all([
        redis.get<number>(DAILY_USER_TOKENS_KEY(day, userId)),
        redis.get<number>(DAILY_USER_COST_KEY(day, userId)),
        redis.get<number>(DAILY_USER_CALLS_KEY(day, userId)),
      ]);
      return {
        day,
        label: dayLabel(day),
        tokens: toFiniteNumber(tokensRaw),
        cost: toFiniteNumber(costRaw),
        calls: toFiniteNumber(callsRaw),
      };
    }),
  );
}

/**
 * Cost/token totals grouped by model for a single user across the last `days`
 * days, sorted by cost desc. Reads the per-user per-model daily buckets.
 */
export async function getUserCostBreakdownByModel(
  userId: string,
  modelIds: string[],
  days = 7,
): Promise<CostBreakdownItem[]> {
  const redis = getRedis();
  const dayKeys = recentDayKeys(days);
  const items = await Promise.all(
    modelIds.map(async (modelId) => {
      let cost = 0;
      let tokens = 0;
      for (const day of dayKeys) {
        const [costRaw, tokensRaw] = await Promise.all([
          redis.get<number>(DAILY_USER_MODEL_COST_KEY(day, userId, modelId)),
          redis.get<number>(DAILY_USER_MODEL_TOKENS_KEY(day, userId, modelId)),
        ]);
        cost += toFiniteNumber(costRaw);
        tokens += toFiniteNumber(tokensRaw);
      }
      return { id: modelId, cost, tokens };
    }),
  );
  return items
    .filter((item) => item.cost > 0 || item.tokens > 0)
    .sort((a, b) => b.cost - a.cost);
}
