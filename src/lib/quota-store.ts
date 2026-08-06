import { getRedis } from "@/lib/redis";
import { getDefaultQuotaCredits } from "@/lib/api-config-store";
import { findUserById, isAdminEmail } from "@/lib/user-store";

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
// Per-model hourly call counters: `model:calls:<modelId>` -> { "YYYYMMDDHH": n }
const MODEL_CALLS_KEY = (modelId: string) => `model:calls:${modelId}`;

const USAGE_LOG_MAX = 200;
const HOURS_RETAINED = 24 * 7; // keep 7 days of hourly buckets

/**
 * Credit allotment granted to admin accounts on first use. Admins operate and
 * test the relay, so they get a much larger pool than regular members (whose
 * grant comes from the configurable default quota).
 */
const ADMIN_QUOTA_CREDITS = 1000;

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
 * Whether the given user is an admin, by stored role or the email allowlist.
 * Returns false for unknown users (e.g. before the account record exists).
 */
async function isAdminUser(userId: string): Promise<boolean> {
  const user = await findUserById(userId);
  if (!user) return false;
  return user.role === "admin" || isAdminEmail(user.email);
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

  if (await isAdminUser(userId)) {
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

    await bumpModelCall(entry.model);
  } catch (error) {
    console.warn("[quota-store] recordUsage failed", error);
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
  const daily = await redis.get<{ tokens: number; cost: number }>(
    DAILY_KEY(todayKey(date)),
  );
  return daily ?? { tokens: 0, cost: 0 };
}
