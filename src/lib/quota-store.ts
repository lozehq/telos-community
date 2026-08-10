import { getRedis } from "@/lib/redis";
import { getDefaultQuotaCredits } from "@/lib/api-config-store";
import { isAdminUserById } from "@/lib/user-store";
import { recordApiCall } from "@/lib/api-audit-store";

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
  // Audit context (optional; present for real relay calls). Lets the admin
  // audit view attribute each call to an API key and a real client IP.
  keyId?: string;
  keyPrefix?: string;
  ip?: string;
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
 * Pre-authorize a request by holding `estimatedCost` against the user's balance
 * up-front. Fails when the user has no credits left. The hold is applied with
 * an atomic INCRBYFLOAT, so concurrent requests can each only pass the balance
 * check once, bounding total overspend to roughly one in-flight request.
 */
export async function reserveCredits(
  userId: string,
  estimatedCost: number,
): Promise<ReservationResult> {
  const redis = getRedis();
  const snapshot = await getQuota(userId);
  if (snapshot.remainingCredits <= 0) {
    return { ok: false, reservedCredits: 0, snapshot };
  }

  const reservedCredits =
    Number.isFinite(estimatedCost) && estimatedCost > 0 ? estimatedCost : 0;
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
): Promise<void> {
  const redis = getRedis();
  try {
    const actualCost =
      Number.isFinite(entry.cost) && entry.cost > 0 ? entry.cost : 0;

    let finalCharge: number;
    if (outcome === "failed") {
      finalCharge = 0;
    } else if (outcome === "unmetered") {
      finalCharge = Math.max(reservedCredits, 0);
    } else {
      finalCharge = actualCost;
    }

    const delta = finalCharge - reservedCredits;
    if (delta !== 0) {
      await redis.incrbyfloat(USED_KEY(userId), delta);
    }

    if (outcome === "failed") {
      // Nothing was consumed; don't pollute usage logs or aggregates.
      return;
    }

    const loggedEntry: UsageLogEntry = { ...entry, cost: finalCharge };
    await redis.lpush(LOG_KEY(userId), loggedEntry);
    await redis.ltrim(LOG_KEY(userId), 0, USAGE_LOG_MAX - 1);

    const day = todayKey();
    if (entry.totalTokens > 0) {
      await redis.incrbyfloat(DAILY_TOKENS_KEY(day), entry.totalTokens);
    }
    if (finalCharge > 0) {
      await redis.incrbyfloat(DAILY_COST_KEY(day), finalCharge);
    }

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
      cost: finalCharge,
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
