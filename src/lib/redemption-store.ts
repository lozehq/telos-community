import { randomBytes, randomUUID } from "node:crypto";
import { getRedis } from "@/lib/redis";
import {
  addCreditGrant,
  removeCreditGrant,
  addPaidCreditGrant,
  removePaidCreditGrant,
  getPaidQuota,
} from "@/lib/quota-store";
import { isEmailConfigured, sendRechargeSuccessEmail } from "@/lib/email";
import {
  getAccountPlanAssignment,
  restoreAccountPlan,
  setAccountPlan,
  MEMBER_PLANS,
  type MemberPlanId,
} from "@/lib/member-plan-store";
import { grantUnlimited, revokeUnlimited } from "@/lib/unlimited-store";
import { notify } from "@/lib/notification-store";
import {
  normalizeRedeemCode,
  formatDurationSeconds,
  type RedemptionCode,
  type RedemptionRecord,
} from "@/lib/redemption-defs";

// 纯类型/纯函数在 redemption-defs.ts,这里再导出方便服务端单点引入。
export {
  normalizeRedeemCode,
  formatCodeForDisplay,
  describeCode,
  describeRecord,
  type RedemptionCode,
  type RedemptionRecord,
  type RedeemRewardKind,
} from "@/lib/redemption-defs";

/**
 * 兑换码系统(服务端)。
 *
 * 奖励三种形态:
 * - credits:   额度包(可带期限,如 1 分钟/1 小时后过期),进入 quota-store
 *              的 grant 机制,消耗优先扣最快到期的包;
 * - plan:      会员套餐(可带天数),复用 member-plan-store;兑换时记录原套餐,
 *              撤销时自动恢复;
 * - unlimited: 无限额度体验卡(时长可叠加顺延),生效期间不扣任何额度。
 *
 * 防刷设计:
 * - 每用户每码限兑 perUserLimit 次 —— INCR 原子计数,超限立即回滚;
 * - 总量 maxRedemptions —— INCR 原子计数,兑完即拒;
 * - 路由层另有频率限制与失败锁定(见 /api/redeem);
 * - 每条记录带兑换时 IP,配合关联风控排查团伙。
 *
 * Redis 结构:
 *   redeem:code:<CODE>               -> RedemptionCode JSON
 *   redeem:codes                     -> set,所有码(规范化)
 *   redeem:code:<CODE>:count         -> 已兑次数(INCR,权威值)
 *   redeem:code:<CODE>:u:<userId>    -> 该用户兑此码次数(INCR)
 *   redeem:record:<id>               -> RedemptionRecord JSON(撤销按 id 定位)
 *   redeem:records                   -> JSON 数组,全局记录(新在前,2000 封顶)
 *   redeem:code:<CODE>:records       -> JSON 数组,单码记录(500 封顶)
 *   redeem:user:<userId>:records     -> JSON 数组,我的记录(100 封顶)
 */

const CODE_KEY = (code: string) => `redeem:code:${code}`;
const CODES_SET = "redeem:codes";
const COUNT_KEY = (code: string) => `redeem:code:${code}:count`;
const USER_COUNT_KEY = (code: string, userId: string) =>
  `redeem:code:${code}:u:${userId}`;
const RECORD_KEY = (recordId: string) => `redeem:record:${recordId}`;
const GLOBAL_RECORDS_KEY = "redeem:records";
const CODE_RECORDS_KEY = (code: string) => `redeem:code:${code}:records`;
const USER_RECORDS_KEY = (userId: string) => `redeem:user:${userId}:records`;

const GLOBAL_RECORDS_MAX = 2000;
const CODE_RECORDS_MAX = 500;
const USER_RECORDS_MAX = 100;

/** 生成码的字符集:去掉易混淆的 0/O/1/I/L。 */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_BODY_LENGTH = 12;
const MAX_BATCH = 200;

/* ------------------------------------------------------------------------ */
/* 创建                                                                       */
/* ------------------------------------------------------------------------ */

export type CreateCodeInput = {
  kind: "credits" | "plan" | "unlimited";
  credits?: number;
  creditTtlSeconds?: number | null;
  creditCategory?: "free" | "paid";
  planId?: string;
  planDays?: number | null;
  unlimitedSeconds?: number;
  maxRedemptions?: number;
  perUserLimit?: number;
  /** 码本身有效期(秒);null/0 = 永不过期。 */
  codeTtlSeconds?: number | null;
  note?: string;
  /** 生成前缀(默认 TELOS),仅字母数字。 */
  prefix?: string;
  /** 指定完整码(vanity code);提供时忽略 prefix 且只生成一个。 */
  exactCode?: string;
  /** 生成数量(1..MAX_BATCH)。 */
  count?: number;
  createdBy: string;
};

function generateCodeBody(): string {
  const bytes = randomBytes(CODE_BODY_LENGTH);
  let body = "";
  for (let i = 0; i < CODE_BODY_LENGTH; i += 1) {
    // 31 个字符的模偏差对兑换码场景可忽略(非安全密钥,且总量极小)。
    body += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return body;
}

/** 校验创建参数,返回错误消息或 null(通过)。 */
export function validateCodeInput(input: CreateCodeInput): string | null {
  if (input.kind === "credits") {
    if (
      typeof input.credits !== "number" ||
      !Number.isFinite(input.credits) ||
      input.credits <= 0 ||
      input.credits > 100_000
    ) {
      return "额度数量需在 0 到 100000 之间";
    }
    const ttl = input.creditTtlSeconds;
    if (ttl !== null && ttl !== undefined && ttl !== 0) {
      if (!Number.isFinite(ttl) || ttl < 30 || ttl > 365 * 86400) {
        return "额度有效期需在 30 秒到 365 天之间";
      }
    }
  } else if (input.kind === "plan") {
    if (
      typeof input.planId !== "string" ||
      !MEMBER_PLANS.some((plan) => plan.id === input.planId) ||
      input.planId === "free"
    ) {
      return "未知的会员套餐(不能兑换 Free)";
    }
    const days = input.planDays;
    if (days !== null && days !== undefined && days !== 0) {
      if (!Number.isFinite(days) || days < 1 || days > 3650) {
        return "会员天数需在 1 到 3650 之间";
      }
    }
  } else if (input.kind === "unlimited") {
    if (
      typeof input.unlimitedSeconds !== "number" ||
      !Number.isFinite(input.unlimitedSeconds) ||
      input.unlimitedSeconds < 30 ||
      input.unlimitedSeconds > 30 * 86400
    ) {
      return "无限体验时长需在 30 秒到 30 天之间";
    }
  } else {
    return "未知的兑换类型";
  }

  const maxRedemptions = input.maxRedemptions ?? 1;
  if (
    !Number.isFinite(maxRedemptions) ||
    maxRedemptions < 0 ||
    maxRedemptions > 100_000
  ) {
    return "总兑换次数需在 0(不限)到 100000 之间";
  }
  const perUserLimit = input.perUserLimit ?? 1;
  if (!Number.isFinite(perUserLimit) || perUserLimit < 1 || perUserLimit > 100) {
    return "每用户限兑次数需在 1 到 100 之间";
  }
  const codeTtl = input.codeTtlSeconds;
  if (codeTtl !== null && codeTtl !== undefined && codeTtl !== 0) {
    if (!Number.isFinite(codeTtl) || codeTtl < 60 || codeTtl > 365 * 86400) {
      return "兑换码有效期需在 1 分钟到 365 天之间";
    }
  }
  return null;
}

/**
 * 创建兑换码(支持批量)。返回创建的码列表;exactCode 冲突或批量中遇到
 * 碰撞重试失败时抛错。
 */
export async function createRedemptionCodes(
  input: CreateCodeInput,
): Promise<RedemptionCode[]> {
  const validationError = validateCodeInput(input);
  if (validationError) throw new Error(validationError);

  const redis = getRedis();
  const count = Math.min(
    MAX_BATCH,
    Math.max(1, Math.floor(input.count ?? 1) || 1),
  );
  const batchId = count > 1 ? randomUUID().slice(0, 8) : null;
  const prefix = normalizeRedeemCode(input.prefix ?? "TELOS").slice(0, 12);
  const note = (input.note ?? "").slice(0, 100);
  const expiresAt =
    input.codeTtlSeconds && input.codeTtlSeconds > 0
      ? Date.now() + input.codeTtlSeconds * 1000
      : null;

  const created: RedemptionCode[] = [];
  for (let i = 0; i < count; i += 1) {
    let canonical: string | null = null;
    if (input.exactCode) {
      const exact = normalizeRedeemCode(input.exactCode);
      if (exact.length < 4 || exact.length > 32) {
        throw new Error("自定义兑换码需为 4 到 32 位字母数字");
      }
      canonical = exact;
    } else {
      // 碰撞重试:12 位随机体几乎不可能撞,但仍防御。
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = `${prefix}${generateCodeBody()}`;
        if (!(await redis.get(CODE_KEY(candidate)))) {
          canonical = candidate;
          break;
        }
      }
    }
    if (!canonical) throw new Error("生成兑换码失败,请重试");
    if (await redis.get<RedemptionCode>(CODE_KEY(canonical))) {
      throw new Error(`兑换码 ${canonical} 已存在`);
    }

    const code: RedemptionCode = {
      code: canonical,
      batchId,
      kind: input.kind,
      credits: input.kind === "credits" ? input.credits : undefined,
      creditTtlSeconds:
        input.kind === "credits" && input.creditTtlSeconds
          ? Math.floor(input.creditTtlSeconds)
          : null,
      creditCategory:
        input.kind === "credits"
          ? input.creditCategory === "paid"
            ? "paid"
            : "free"
          : undefined,
      planId: input.kind === "plan" ? input.planId : undefined,
      planDays:
        input.kind === "plan" && input.planDays
          ? Math.floor(input.planDays)
          : null,
      unlimitedSeconds:
        input.kind === "unlimited" && input.unlimitedSeconds
          ? Math.floor(input.unlimitedSeconds)
          : undefined,
      maxRedemptions: Math.floor(input.maxRedemptions ?? 1),
      perUserLimit: Math.floor(input.perUserLimit ?? 1),
      expiresAt,
      status: "active",
      note,
      createdBy: input.createdBy,
      createdAt: Date.now(),
    };
    await redis.set(CODE_KEY(canonical), code);
    await redis.sadd(CODES_SET, canonical);
    created.push(code);
    if (input.exactCode) break;
  }
  return created;
}

/* ------------------------------------------------------------------------ */
/* 兑换                                                                       */
/* ------------------------------------------------------------------------ */

export type RedeemResult =
  | { ok: true; record: RedemptionRecord; code: RedemptionCode }
  | { ok: false; error: string };

/** 发奖结果:记录 + 事后通知闭包(通知为纯副作用,失败不影响兑换)。 */
type GrantedReward = {
  record: RedemptionRecord;
  notifyUser: () => Promise<void>;
};

/** 发放奖励并构建记录(不含计数、落库与通知,由 redeemCode 编排)。 */
async function grantReward(
  code: RedemptionCode,
  input: { userId: string; email: string; displayName: string; ip: string },
  recordId: string,
): Promise<GrantedReward> {
  const now = Date.now();
  const base: RedemptionRecord = {
    id: recordId,
    code: code.code,
    batchId: code.batchId,
    userId: input.userId,
    userEmail: input.email,
    userDisplayName: input.displayName,
    kind: code.kind,
    redeemedAt: now,
    ip: input.ip,
    status: "active",
  };

  if (code.kind === "credits") {
    const credits = code.credits ?? 0;
    const creditExpiresAt = code.creditTtlSeconds
      ? now + code.creditTtlSeconds * 1000
      : null;
    if (code.creditCategory === "paid") {
      await addPaidCreditGrant(input.userId, {
        id: recordId,
        amount: credits,
        expiresAt: creditExpiresAt,
        source: "recharge",
      });
      return {
        record: { ...base, credits, creditExpiresAt, creditCategory: "paid" },
        // 通知需要余额读数:延迟到闭包里执行,读失败不再牵连发奖结果。
        notifyUser: async () => {
          const balanceAfter = (await getPaidQuota(input.userId))
            .paidRemainingCredits;
          await notify(input.userId, {
            type: "quota",
            title: "充值成功",
            body: `充值成功，兑换码 ${code.code} 已到账 ${credits} 额度${
              creditExpiresAt
                ? `，有效期 ${formatDurationSeconds(code.creditTtlSeconds ?? 0)}`
                : "（永久有效）"
            }。当前付费额度余额 ${balanceAfter}。`,
            href: "/account",
          });
          if (isEmailConfigured() && input.email) {
            try {
              await sendRechargeSuccessEmail(input.email, {
                credits,
                code: code.code,
                balanceAfter,
                at: now,
              });
            } catch (error) {
              console.error("[redemption] recharge email failed", error);
            }
          }
        },
      };
    }
    await addCreditGrant(input.userId, {
      id: recordId,
      amount: credits,
      expiresAt: creditExpiresAt,
      source: "redemption",
    });
    return {
      record: { ...base, credits, creditExpiresAt, creditCategory: "free" },
      notifyUser: async () => {
        await notify(input.userId, {
          type: "quota",
          title: "兑换成功",
          body: `兑换码 ${code.code} 已到账 ${credits} 额度${
            creditExpiresAt
              ? `,有效期 ${formatDurationSeconds(code.creditTtlSeconds ?? 0)},到期未用完自动失效`
              : "(永久有效)"
          }。`,
          href: "/account",
        });
      },
    };
  }

  if (code.kind === "plan") {
    const planId = (code.planId ?? "free") as MemberPlanId;
    // 记录原套餐,撤销时恢复。
    const prev = await getAccountPlanAssignment(input.userId);
    await setAccountPlan(input.userId, planId, {
      durationDays: code.planDays ?? null,
    });
    return {
      record: {
        ...base,
        planId,
        planDays: code.planDays ?? null,
        prevPlan: { planId: prev.planId, expiresAt: prev.expiresAt },
      },
      notifyUser: async () => {
        await notify(input.userId, {
          type: "plan",
          title: "会员兑换成功",
          body: `兑换码 ${code.code} 已开通「${planId}」套餐${
            code.planDays ? `,有效期 ${code.planDays} 天` : "(永久)"
          }。`,
          href: "/account",
        });
      },
    };
  }

  // unlimited
  const seconds = code.unlimitedSeconds ?? 0;
  const until = await grantUnlimited(input.userId, recordId, seconds);
  return {
    record: { ...base, unlimitedSeconds: seconds, unlimitedUntil: until },
    notifyUser: async () => {
      await notify(input.userId, {
        type: "quota",
        title: "无限额度体验已开启",
        body: `兑换码 ${code.code} 已开启 ${formatDurationSeconds(seconds)} 无限额度${
          until > now + seconds * 1000 ? "(与已有体验时间叠加顺延)" : ""
        },到期自动恢复按量计费。`,
        href: "/account",
      });
    },
  };
}

/** 记录落库:指针 key + 全局/单码/单用户三个列表(新在前,各自封顶)。 */
async function writeRecord(record: RedemptionRecord): Promise<void> {
  const redis = getRedis();
  await redis.set(RECORD_KEY(record.id), record);
  const targets: Array<{ key: string; cap: number }> = [
    { key: GLOBAL_RECORDS_KEY, cap: GLOBAL_RECORDS_MAX },
    { key: CODE_RECORDS_KEY(record.code), cap: CODE_RECORDS_MAX },
    { key: USER_RECORDS_KEY(record.userId), cap: USER_RECORDS_MAX },
  ];
  for (const target of targets) {
    const list = await redis.get<RedemptionRecord[]>(target.key);
    const next = [record, ...(Array.isArray(list) ? list : [])].slice(
      0,
      target.cap,
    );
    await redis.set(target.key, next);
  }
}

/** 更新一条记录(撤销状态回写到指针与所有列表)。 */
async function updateRecordEverywhere(record: RedemptionRecord): Promise<void> {
  const redis = getRedis();
  await redis.set(RECORD_KEY(record.id), record);
  const keys = [
    GLOBAL_RECORDS_KEY,
    CODE_RECORDS_KEY(record.code),
    USER_RECORDS_KEY(record.userId),
  ];
  for (const key of keys) {
    const list = await redis.get<RedemptionRecord[]>(key);
    if (!Array.isArray(list)) continue;
    if (!list.some((item) => item.id === record.id)) continue;
    await redis.set(
      key,
      list.map((item) => (item.id === record.id ? record : item)),
    );
  }
}

/**
 * 用户兑换。计数用原子 INCR,超限立即回滚;发奖失败同样回滚,允许重试。
 */
export async function redeemCode(input: {
  userId: string;
  email: string;
  displayName: string;
  rawCode: string;
  ip: string;
}): Promise<RedeemResult> {
  const redis = getRedis();
  const canonical = normalizeRedeemCode(input.rawCode);
  if (!canonical) return { ok: false, error: "请输入兑换码" };

  const code = await redis.get<RedemptionCode>(CODE_KEY(canonical));
  if (!code) return { ok: false, error: "兑换码不存在,请检查后再试" };
  if (code.status !== "active") {
    return { ok: false, error: "该兑换码已被停用" };
  }
  if (code.expiresAt !== null && code.expiresAt <= Date.now()) {
    return { ok: false, error: "该兑换码已过期" };
  }

  // 每用户限兑(原子计数;超限回滚并拒绝)。
  const perUserCap = Math.max(1, code.perUserLimit || 1);
  const userCount = await redis.incr(USER_COUNT_KEY(canonical, input.userId));
  if (userCount > perUserCap) {
    await redis.incrbyfloat(USER_COUNT_KEY(canonical, input.userId), -1);
    return {
      ok: false,
      error:
        perUserCap === 1
          ? "你已兑换过该兑换码,不能重复领取"
          : `该兑换码每人限兑 ${perUserCap} 次,你已达上限`,
    };
  }
  // 总量限制(原子计数;兑完回滚并拒绝)。
  const total = await redis.incr(COUNT_KEY(canonical));
  if (code.maxRedemptions > 0 && total > code.maxRedemptions) {
    await redis.incrbyfloat(COUNT_KEY(canonical), -1);
    await redis.incrbyfloat(USER_COUNT_KEY(canonical, input.userId), -1);
    return { ok: false, error: "来晚了,该兑换码已被兑完" };
  }

  const recordId = randomUUID();
  let granted: GrantedReward;
  try {
    granted = await grantReward(code, input, recordId);
  } catch (error) {
    // 发奖中途失败:奖励未落进用户账户,回滚计数,允许用户重试。
    await redis.incrbyfloat(COUNT_KEY(canonical), -1).catch(() => {});
    await redis
      .incrbyfloat(USER_COUNT_KEY(canonical, input.userId), -1)
      .catch(() => {});
    console.error("[redemption] grant failed", error);
    return { ok: false, error: "兑换失败,请稍后重试" };
  }

  // 发奖已成功:奖励已进入用户账户 —— 从这里起必须按成功返回并保留计数。
  // 旧行为在落库失败时回滚计数并报"失败",用户重试会重复发奖。
  let persisted = false;
  for (let attempt = 1; attempt <= 3 && !persisted; attempt += 1) {
    try {
      await writeRecord(granted.record);
      persisted = true;
    } catch (error) {
      console.error(
        `[redemption] write record failed (attempt ${attempt})`,
        error,
      );
    }
  }
  if (!persisted) {
    // 奖励不撤回;记录缺失只能留待人工对账,必须留下告警痕迹。
    console.error(
      "[redemption] record never persisted after retries — manual reconciliation needed",
      granted.record.id,
      granted.record.code,
      granted.record.userId,
    );
  }

  // 通知/邮件为纯副作用,失败不影响兑换结果。
  try {
    await granted.notifyUser();
  } catch (error) {
    console.error("[redemption] notify after grant failed", error);
  }

  return { ok: true, record: granted.record, code };
}

/* ------------------------------------------------------------------------ */
/* 撤销                                                                       */
/* ------------------------------------------------------------------------ */

export type RevokeResult = { ok: true; detail: string } | { ok: false; error: string };

/**
 * 撤销一笔兑换。
 * - credits: mode "unused" 只收回未消耗部分(默认,温和);
 *            mode "full" 全额追回,已消耗部分转为欠费。
 * - plan:    若用户当前套餐仍是该码发放的套餐,恢复为兑换前的套餐;
 *            否则只标记撤销,不动用户当前套餐。
 * - unlimited: 移除该张体验卡(叠加的其他卡不受影响)。
 */
export async function revokeRedemption(input: {
  recordId: string;
  revokedBy: string;
  mode?: "unused" | "full";
  note?: string;
}): Promise<RevokeResult> {
  const redis = getRedis();
  const record = await redis.get<RedemptionRecord>(RECORD_KEY(input.recordId));
  if (!record) return { ok: false, error: "兑换记录不存在" };
  if (record.status !== "active") {
    return { ok: false, error: "该记录已是撤销状态" };
  }

  const mode = input.mode === "full" ? "full" : "unused";
  let detail = "";

  if (record.kind === "credits") {
    const removed =
      record.creditCategory === "paid"
        ? await removePaidCreditGrant(record.userId, record.id, mode)
        : await removeCreditGrant(record.userId, record.id, mode);
    if (!removed) {
      return {
        ok: false,
        error: "该笔额度包已不存在(可能已到期自动失效),无需撤销",
      };
    }
    detail =
      mode === "full"
        ? `已全额追回 ${removed.amount} 额度(已消耗部分转为欠费)`
        : `已收回未消耗部分(包面额 ${removed.amount})`;
  } else if (record.kind === "plan") {
    const current = await getAccountPlanAssignment(record.userId);
    if (current.planId === record.planId) {
      const prev = record.prevPlan ?? { planId: "free", expiresAt: null };
      await restoreAccountPlan(record.userId, {
        planId: (prev.planId || "free") as MemberPlanId,
        expiresAt: prev.expiresAt ?? null,
      });
      detail = `已撤销「${record.planId}」套餐,恢复为 ${prev.planId || "free"}`;
    } else {
      detail = `用户当前套餐为「${current.planId}」,与本记录不符,未改动其套餐`;
    }
  } else {
    const removed = await revokeUnlimited(record.userId, record.id);
    detail = removed
      ? "已撤销该张无限体验卡"
      : "体验卡已到期失效,仅标记撤销";
  }

  const revoked: RedemptionRecord = {
    ...record,
    status: "revoked",
    revokedAt: Date.now(),
    revokedBy: input.revokedBy,
    revokeNote: [mode === "full" ? "全额追回" : null, input.note ?? null, detail]
      .filter(Boolean)
      .join(";"),
  };
  await updateRecordEverywhere(revoked);

  await notify(record.userId, {
    type: "system",
    title: "兑换已被撤销",
    body: `你通过兑换码 ${record.code} 获得的${
      record.kind === "credits"
        ? `${record.credits ?? 0} 额度`
        : record.kind === "plan"
          ? `「${record.planId}」会员`
          : "无限额度体验"
    }已被管理员撤销。${detail}。如有疑问请联系管理员。`,
    href: "/account",
  });

  return { ok: true, detail };
}

/* ------------------------------------------------------------------------ */
/* 查询(管理后台 / 用户中心)                                                  */
/* ------------------------------------------------------------------------ */

export type RedemptionCodeView = RedemptionCode & {
  redeemedCount: number;
  /** 码本身是否已过有效期。 */
  expired: boolean;
};

export async function listRedemptionCodes(): Promise<RedemptionCodeView[]> {
  const redis = getRedis();
  const members = await redis.smembers(CODES_SET);
  const now = Date.now();
  const views = await Promise.all(
    members.map(async (member) => {
      const code = await redis.get<RedemptionCode>(CODE_KEY(member));
      if (!code) return null;
      const countRaw = await redis.get<number>(COUNT_KEY(member));
      const redeemedCount =
        typeof countRaw === "number" && Number.isFinite(countRaw)
          ? countRaw
          : 0;
      return {
        ...code,
        redeemedCount,
        expired: code.expiresAt !== null && code.expiresAt <= now,
      } satisfies RedemptionCodeView;
    }),
  );
  return views
    .filter((view): view is RedemptionCodeView => view !== null)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getRedemptionCode(
  rawCode: string,
): Promise<RedemptionCodeView | null> {
  const redis = getRedis();
  const canonical = normalizeRedeemCode(rawCode);
  const code = await redis.get<RedemptionCode>(CODE_KEY(canonical));
  if (!code) return null;
  const countRaw = await redis.get<number>(COUNT_KEY(canonical));
  return {
    ...code,
    redeemedCount:
      typeof countRaw === "number" && Number.isFinite(countRaw) ? countRaw : 0,
    expired: code.expiresAt !== null && code.expiresAt <= Date.now(),
  };
}

export async function setRedemptionCodeStatus(
  rawCode: string,
  status: "active" | "disabled",
): Promise<boolean> {
  const redis = getRedis();
  const canonical = normalizeRedeemCode(rawCode);
  const code = await redis.get<RedemptionCode>(CODE_KEY(canonical));
  if (!code) return false;
  await redis.set(CODE_KEY(canonical), { ...code, status });
  return true;
}

/** 删除兑换码:仅允许从未被兑换过的码;有记录的码应停用保留审计。 */
export async function deleteRedemptionCode(
  rawCode: string,
): Promise<{ ok: boolean; error?: string }> {
  const redis = getRedis();
  const canonical = normalizeRedeemCode(rawCode);
  const countRaw = await redis.get<number>(COUNT_KEY(canonical));
  if (typeof countRaw === "number" && countRaw > 0) {
    return { ok: false, error: "该码已有兑换记录,请改用停用以保留审计" };
  }
  await redis.del(CODE_KEY(canonical), CODE_RECORDS_KEY(canonical));
  await redis.srem(CODES_SET, canonical);
  return { ok: true };
}

async function readRecordList(key: string): Promise<RedemptionRecord[]> {
  const redis = getRedis();
  const list = await redis.get<RedemptionRecord[]>(key);
  return Array.isArray(list) ? list.filter(Boolean) : [];
}

export async function listGlobalRecords(limit = 200): Promise<RedemptionRecord[]> {
  const list = await readRecordList(GLOBAL_RECORDS_KEY);
  return list.slice(0, Math.max(1, limit));
}

export async function listCodeRecords(rawCode: string): Promise<RedemptionRecord[]> {
  return readRecordList(CODE_RECORDS_KEY(normalizeRedeemCode(rawCode)));
}

export async function listUserRecords(userId: string): Promise<RedemptionRecord[]> {
  return readRecordList(USER_RECORDS_KEY(userId));
}

/** 管理后台头部统计。 */
export async function getRedemptionStats(): Promise<{
  totalCodes: number;
  activeCodes: number;
  totalRedemptions: number;
  activeRecords: number;
  revokedRecords: number;
  creditsOutstanding: number;
}> {
  const [codes, records] = await Promise.all([
    listRedemptionCodes(),
    listGlobalRecords(GLOBAL_RECORDS_MAX),
  ]);
  const activeRecords = records.filter((record) => record.status === "active");
  return {
    totalCodes: codes.length,
    activeCodes: codes.filter((code) => code.status === "active" && !code.expired)
      .length,
    totalRedemptions: records.length,
    activeRecords: activeRecords.length,
    revokedRecords: records.length - activeRecords.length,
    creditsOutstanding: activeRecords
      .filter((record) => record.kind === "credits")
      .reduce((sum, record) => sum + (record.credits ?? 0), 0),
  };
}
