import { getRedis } from "@/lib/redis";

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
  cost: number;
};

/**
 * Extract the real client IP from proxy headers. Behind nginx/Cloudflare the
 * left-most `x-forwarded-for` entry is the origin client; fall back through the
 * common alternatives. Returns "unknown" when nothing usable is present.
 */
export function extractClientIp(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }
  return (
    headers.get("cf-connecting-ip") ||
    headers.get("x-real-ip") ||
    headers.get("true-client-ip") ||
    "unknown"
  );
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
