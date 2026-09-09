import { getRedis } from "@/lib/redis";
import { recordAssociation } from "@/lib/assoc-store";

/**
 * Full audit trail for the API relay: every completed request is logged with
 * its API key (prefix), real client IP, model, token usage, and credit cost.
 *
 * Storage (Redis):
 * - `api:audit:recent`                 LIST of the most recent calls (JSON), newest first, capped
 * - `api:audit:idx:keys|ips|models`    SETs indexing every key/ip/model ever seen (for aggregation)
 * - `api:audit:key:<keyId>:{count,tokens,cost}`   atomic lifetime counters per key
 * - `api:audit:key:<keyId>:meta`       { keyPrefix, userId, lastAt, lastIp }
 * - `api:audit:ip:<ip>:{count,tokens,cost}`       atomic lifetime counters per IP
 * - `api:audit:ip:<ip>:meta`           { lastAt, lastKeyPrefix }
 * - `api:audit:model:<model>:{count,tokens,cost}` atomic lifetime counters per model
 *
 * Aggregates use INCRBYFLOAT so lifetime totals are exact and never lost, while
 * the capped recent list powers the detailed table.
 */

const RECENT_KEY = "api:audit:recent";
const RECENT_MAX = 5000;

const IDX_KEYS = "api:audit:idx:keys";
const IDX_IPS = "api:audit:idx:ips";
const IDX_MODELS = "api:audit:idx:models";

const keyCount = (keyId: string) => `api:audit:key:${keyId}:count`;
const keyTokens = (keyId: string) => `api:audit:key:${keyId}:tokens`;
const keyCost = (keyId: string) => `api:audit:key:${keyId}:cost`;
const keyMeta = (keyId: string) => `api:audit:key:${keyId}:meta`;
// Reverse map: which IPs have used a given key (for "this key is shared with
// how many distinct IPs" admin visibility).
const keyIps = (keyId: string) => `api:audit:key:${keyId}:ips`;
// Per (key, ip) pair counters so each IP's usage on a key can be shown.
const keyIpCount = (keyId: string, ip: string) =>
  `api:audit:key:${keyId}:ip:${ip}:count`;
const keyIpCost = (keyId: string, ip: string) =>
  `api:audit:key:${keyId}:ip:${ip}:cost`;
const keyIpMeta = (keyId: string, ip: string) =>
  `api:audit:key:${keyId}:ip:${ip}:meta`;

const ipCount = (ip: string) => `api:audit:ip:${ip}:count`;
const ipTokens = (ip: string) => `api:audit:ip:${ip}:tokens`;
const ipCost = (ip: string) => `api:audit:ip:${ip}:cost`;
const ipMeta = (ip: string) => `api:audit:ip:${ip}:meta`;

const modelCount = (model: string) => `api:audit:model:${model}:count`;
const modelTokens = (model: string) => `api:audit:model:${model}:tokens`;
const modelCost = (model: string) => `api:audit:model:${model}:cost`;

export type ApiCallEndpoint = "anthropic" | "openai";

export type ApiCallAudit = {
  ts: number;
  keyId: string;
  keyPrefix: string;
  userId: string;
  ip: string;
  model: string;
  endpoint: ApiCallEndpoint;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** Cache read/creation tokens (already included in totalTokens). */
  cachedTokens?: number;
  cost: number;
  /** 上游 HTTP 状态码(排障用;早期记录缺省)。 */
  status?: number;
  /** 总耗时 ms。 */
  latencyMs?: number;
  /** 流式首字耗时 ms。 */
  ttftMs?: number;
  /** 上游错误摘要(失败时)。 */
  error?: string;
  /** 客户端应用(从 User-Agent 识别,如 Claude Code / Codex)。 */
  app?: string;
  /** 结算时真实生效的账号/密钥倍率。 */
  usageRate?: number;
  /** 结算时价格中包含的平台倍率(挂牌价 ÷ 基准价)。 */
  priceMultiplier?: number;
  /** 本次扣费按额度来源拆分:付费 / 免费 / 会员套餐。 */
  paidCredits?: number;
  freeCredits?: number;
  planCredits?: number;
};

/**
 * Extract the real client IP from proxy headers.
 *
 * Trust order (most- to least-trustworthy for our self-hosted nginx):
 * 1. `x-real-ip` — nginx sets this from `$remote_addr` (the actual TCP peer),
 *    overwriting any client-supplied value, so it cannot be spoofed through our
 *    reverse proxy. This is the authoritative source behind our own nginx.
 * 2. `cf-connecting-ip` — set by Cloudflare when fronted by CF.
 * 3. `x-forwarded-for` left-most — only trusted because nginx appends the real
 *    peer via `$proxy_add_x_forwarded_for`; a client can still prepend a forged
 *    entry, so this is a fallback, not the primary source.
 *
 * Returns "unknown" when nothing usable is present.
 */
export function extractClientIp(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("true-client-ip")?.trim() || "unknown";
}

/**
 * Best-effort client-app detection from the caller's User-Agent, so the audit
 * trail shows which tool made each call (Claude Code / Codex / 浏览器…)。
 * Returns "" when no UA is present; unknown agents are returned trimmed.
 */
export function detectClientApp(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").trim();
  if (!ua) return "";
  const lower = ua.toLowerCase();
  if (lower.includes("claude-cli") || lower.includes("claude-code")) {
    return "Claude Code";
  }
  if (lower.includes("codex")) return "Codex";
  if (lower.includes("cursor")) return "Cursor";
  if (lower.includes("cline")) return "Cline";
  if (lower.includes("aider")) return "Aider";
  if (lower.includes("openai") && lower.includes("python")) {
    return "OpenAI Python SDK";
  }
  if (lower.includes("anthropic") && lower.includes("python")) {
    return "Anthropic Python SDK";
  }
  if (lower.includes("curl")) return "curl";
  if (lower.includes("python")) return "Python 脚本";
  if (lower.includes("node")) return "Node.js";
  if (
    lower.includes("mozilla") ||
    lower.includes("chrome") ||
    lower.includes("safari")
  ) {
    return "浏览器";
  }
  return ua.slice(0, 32);
}

/**
 * Record one completed API call: append to the recent list and bump the
 * lifetime aggregate counters for its key, IP, and model. Best-effort — any
 * failure is swallowed so auditing never breaks the actual API response.
 */
export async function recordApiCall(call: ApiCallAudit): Promise<void> {
  const redis = getRedis();
  try {
    const ip = call.ip || "unknown";
    const tokens = Number.isFinite(call.totalTokens) ? call.totalTokens : 0;
    const cost = Number.isFinite(call.cost) && call.cost > 0 ? call.cost : 0;

    await redis.lpush(RECENT_KEY, { ...call, ip });
    await redis.ltrim(RECENT_KEY, 0, RECENT_MAX - 1);

    if (call.keyId) {
      await redis.sadd(IDX_KEYS, call.keyId);
      await redis.incrbyfloat(keyCount(call.keyId), 1);
      if (tokens > 0) await redis.incrbyfloat(keyTokens(call.keyId), tokens);
      if (cost > 0) await redis.incrbyfloat(keyCost(call.keyId), cost);
      await redis.set(keyMeta(call.keyId), {
        keyPrefix: call.keyPrefix,
        userId: call.userId,
        lastAt: call.ts,
        lastIp: ip,
      });

      // Reverse map key -> IPs (and per-(key,ip) counters) so the admin can see
      // exactly which distinct IPs are using a shared key and how much each
      // consumed. This powers "this key is being used by N IPs" + per-IP rows.
      await redis.sadd(keyIps(call.keyId), ip);
      await redis.incrbyfloat(keyIpCount(call.keyId, ip), 1);
      if (cost > 0) await redis.incrbyfloat(keyIpCost(call.keyId, ip), cost);
      await redis.set(keyIpMeta(call.keyId, ip), {
        lastAt: call.ts,
        lastModel: call.model,
      });
    }

    await redis.sadd(IDX_IPS, ip);
    await redis.incrbyfloat(ipCount(ip), 1);
    if (tokens > 0) await redis.incrbyfloat(ipTokens(ip), tokens);
    if (cost > 0) await redis.incrbyfloat(ipCost(ip), cost);
    await redis.set(ipMeta(ip), {
      lastAt: call.ts,
      lastKeyPrefix: call.keyPrefix,
      lastUserId: call.userId,
    });

    if (call.model) {
      await redis.sadd(IDX_MODELS, call.model);
      await redis.incrbyfloat(modelCount(call.model), 1);
      if (tokens > 0) await redis.incrbyfloat(modelTokens(call.model), tokens);
      if (cost > 0) await redis.incrbyfloat(modelCost(call.model), cost);
    }

    // Risk-control association: link the account to this caller IP so the
    // admin console can spot multi-account rings sharing one IP.
    if (call.userId) {
      await recordAssociation(call.userId, ip);
    }
  } catch (error) {
    console.warn("[api-audit] recordApiCall failed", error);
  }
}

function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export type KeyAuditRow = {
  keyId: string;
  keyPrefix: string;
  userId: string;
  count: number;
  totalTokens: number;
  cost: number;
  lastAt: number | null;
  lastIp: string;
};

export type IpAuditRow = {
  ip: string;
  count: number;
  totalTokens: number;
  cost: number;
  lastAt: number | null;
  lastKeyPrefix: string;
};

export type ModelAuditRow = {
  model: string;
  count: number;
  totalTokens: number;
  cost: number;
};

/** Lifetime totals per API key, sorted by cost descending. */
export async function getKeyAudit(): Promise<KeyAuditRow[]> {
  const redis = getRedis();
  const keyIds = await redis.smembers(IDX_KEYS);
  const rows = await Promise.all(
    keyIds.map(async (keyId): Promise<KeyAuditRow> => {
      const [count, tokens, cost, meta] = await Promise.all([
        redis.get<number>(keyCount(keyId)),
        redis.get<number>(keyTokens(keyId)),
        redis.get<number>(keyCost(keyId)),
        redis.get<{
          keyPrefix?: string;
          userId?: string;
          lastAt?: number;
          lastIp?: string;
        }>(keyMeta(keyId)),
      ]);
      return {
        keyId,
        keyPrefix: meta?.keyPrefix ?? "",
        userId: meta?.userId ?? "",
        count: toNumber(count),
        totalTokens: toNumber(tokens),
        cost: toNumber(cost),
        lastAt: typeof meta?.lastAt === "number" ? meta.lastAt : null,
        lastIp: meta?.lastIp ?? "",
      };
    }),
  );
  return rows.sort((a, b) => b.cost - a.cost);
}

/** Lifetime totals per client IP, sorted by request count descending. */
export async function getIpAudit(): Promise<IpAuditRow[]> {
  const redis = getRedis();
  const ips = await redis.smembers(IDX_IPS);
  const rows = await Promise.all(
    ips.map(async (ip): Promise<IpAuditRow> => {
      const [count, tokens, cost, meta] = await Promise.all([
        redis.get<number>(ipCount(ip)),
        redis.get<number>(ipTokens(ip)),
        redis.get<number>(ipCost(ip)),
        redis.get<{ lastAt?: number; lastKeyPrefix?: string }>(ipMeta(ip)),
      ]);
      return {
        ip,
        count: toNumber(count),
        totalTokens: toNumber(tokens),
        cost: toNumber(cost),
        lastAt: typeof meta?.lastAt === "number" ? meta.lastAt : null,
        lastKeyPrefix: meta?.lastKeyPrefix ?? "",
      };
    }),
  );
  return rows.sort((a, b) => b.count - a.count);
}

/** Lifetime totals per model, sorted by request count descending. */
export async function getModelAudit(): Promise<ModelAuditRow[]> {
  const redis = getRedis();
  const models = await redis.smembers(IDX_MODELS);
  const rows = await Promise.all(
    models.map(async (model): Promise<ModelAuditRow> => {
      const [count, tokens, cost] = await Promise.all([
        redis.get<number>(modelCount(model)),
        redis.get<number>(modelTokens(model)),
        redis.get<number>(modelCost(model)),
      ]);
      return {
        model,
        count: toNumber(count),
        totalTokens: toNumber(tokens),
        cost: toNumber(cost),
      };
    }),
  );
  return rows.sort((a, b) => b.count - a.count);
}

/** The most recent individual API calls (newest first). */
export async function getRecentApiCalls(limit = 200): Promise<ApiCallAudit[]> {
  const redis = getRedis();
  const entries = await redis.lrange<ApiCallAudit>(
    RECENT_KEY,
    0,
    Math.max(0, limit - 1),
  );
  return Array.isArray(entries) ? entries : [];
}

/**
 * Every (userId, ip) pair known from the per-key IP indexes. Used to backfill
 * the account-association store with historical data.
 */
export async function getKeyIpAssociations(): Promise<
  { userId: string; ip: string }[]
> {
  const redis = getRedis();
  const keyIds = await redis.smembers(IDX_KEYS);
  const pairs: { userId: string; ip: string }[] = [];
  for (const keyId of keyIds) {
    const [ips, meta] = await Promise.all([
      redis.smembers(keyIps(keyId)),
      redis.get<{ userId?: string }>(keyMeta(keyId)),
    ]);
    const userId = meta?.userId ?? "";
    if (!userId) continue;
    for (const ip of ips) {
      pairs.push({ userId, ip });
    }
  }
  return pairs;
}

export type KeyIpRow = {
  ip: string;
  count: number;
  cost: number;
  lastAt: number | null;
  lastModel: string;
};

/**
 * Per-IP breakdown for a single API key: which distinct IPs have used it, how
 * many calls each made, and how much each cost. Sorted by call count desc.
 * Powers the "this shared key is being used by N IPs" admin view.
 */
export async function getKeyIpBreakdown(keyId: string): Promise<KeyIpRow[]> {
  const redis = getRedis();
  const ips = await redis.smembers(keyIps(keyId));
  const rows = await Promise.all(
    ips.map(async (ip): Promise<KeyIpRow> => {
      const [count, cost, meta] = await Promise.all([
        redis.get<number>(keyIpCount(keyId, ip)),
        redis.get<number>(keyIpCost(keyId, ip)),
        redis.get<{ lastAt?: number; lastModel?: string }>(
          keyIpMeta(keyId, ip),
        ),
      ]);
      return {
        ip,
        count: toNumber(count),
        cost: toNumber(cost),
        lastAt: typeof meta?.lastAt === "number" ? meta.lastAt : null,
        lastModel: meta?.lastModel ?? "",
      };
    }),
  );
  return rows.sort((a, b) => b.count - a.count);
}

/** Distinct IP count for a key (cheap, for list badges). */
export async function getKeyIpCount(keyId: string): Promise<number> {
  const redis = getRedis();
  const ips = await redis.smembers(keyIps(keyId));
  return ips.length;
}
