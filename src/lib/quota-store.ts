import { getRedis } from "@/lib/redis";
import { getDefaultQuotaCredits } from "@/lib/api-config-store";

/**
 * Per-user credit quota + usage logging.
 *
 * - `quota:limitCredits:<userId>`  total granted credits (float)
 * - `quota:usedCredits:<userId>`   consumed credits (float, INCRBYFLOAT)
 * - `usage:log:<userId>`           recent usage entries (LPUSH + LTRIM)
 * - `usage:daily:<yyyymmdd>`       site-wide daily token + cost aggregate
 */

const LIMIT_KEY = (userId: string) => `quota:limitCredits:${userId}`;
const USED_KEY = (userId: string) => `quota:usedCredits:${userId}`;
const LOG_KEY = (userId: string) => `usage:log:${userId}`;
const DAILY_KEY = (day: string) => `usage:daily:${day}`;

const USAGE_LOG_MAX = 200;

export type QuotaSnapshot = {
  limitCredits: number;
  usedCredits: number;
  remainingCredits: number;
};

export type UsageLogEntry = {
  ts: number;
  model: string;
  endpoint: "anthropic" | "openai";
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cost: number;
};

function todayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

/**
 * Ensure the user has a credit limit set (grants the default on first use).
 */
export async function ensureUserQuota(userId: string): Promise<number> {
  const redis = getRedis();
  const existing = await redis.get<number>(LIMIT_KEY(userId));
  if (typeof existing === "number" && Number.isFinite(existing)) {
    return existing;
  }
  const defaultQuota = await getDefaultQuotaCredits();
  await redis.set(LIMIT_KEY(userId), defaultQuota);
  return defaultQuota;
}

export async function getQuota(userId: string): Promise<QuotaSnapshot> {
  const redis = getRedis();
  const limit = await ensureUserQuota(userId);
  const usedRaw = await redis.get<number>(USED_KEY(userId));
  const used = typeof usedRaw === "number" && Number.isFinite(usedRaw)
    ? usedRaw
    : 0;
  const remaining = Math.max(0, limit - used);
  return { limitCredits: limit, usedCredits: used, remainingCredits: remaining };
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
 * Record a completed request: increment used credits, push a usage log entry,
 * and bump the site-wide daily aggregate.
 */
export async function recordUsage(
  userId: string,
  entry: UsageLogEntry,
): Promise<void> {
  const redis = getRedis();
  try {
    if (entry.cost > 0) {
      await redis.incrbyfloat(USED_KEY(userId), entry.cost);
    }
    await redis.lpush(LOG_KEY(userId), entry);
    await redis.ltrim(LOG_KEY(userId), 0, USAGE_LOG_MAX - 1);

    const dailyKey = DAILY_KEY(todayKey());
    const daily = (await redis.get<{ tokens: number; cost: number }>(
      dailyKey,
    )) ?? { tokens: 0, cost: 0 };
    await redis.set(dailyKey, {
      tokens: daily.tokens + entry.totalTokens,
      cost: daily.cost + entry.cost,
    });
  } catch (error) {
    console.warn("[quota-store] recordUsage failed", error);
  }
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
  const daily = await redis.get<{ tokens: number; cost: number }>(
    DAILY_KEY(todayKey(date)),
  );
  return daily ?? { tokens: 0, cost: 0 };
}
