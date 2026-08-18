import { getRedis } from "@/lib/redis";

/**
 * Per-API-key periodic credit allowance ("套餐").
 *
 * Each key can have up to three fixed-window limits (credits):
 *   - h5   : rolling 5-hour window
 *   - week : 7-day window
 *   - month: 30-day window
 *
 * Redis layout:
 *   keyplan:<keyId>                 -> { h5?: number, week?: number, month?: number }
 *   keyplan:used:<keyId>:h5:<ws>    -> consumed credits in current 5h window (float)
 *   keyplan:used:<keyId>:week:<ws>  -> consumed credits in current week window (float)
 *   keyplan:used:<keyId>:month:<ws> -> consumed credits in current month window (float)
 *
 * <ws> is the window-start timestamp (seconds) aligned to the window length.
 * Old windows self-expire via TTL; the current window key is derived from
 * `Math.floor(now / windowSeconds) * windowSeconds`.
 */

export type KeyPlan = {
  h5?: number;
  week?: number;
  month?: number;
};

export type KeyPlanWindowUsage = {
  used: number;
  limit: number | null;
  windowStart: number;
  windowEnd: number;
};

export type KeyPlanAllowance = {
  ok: boolean;
  reason?: string;
  windows: {
    h5: KeyPlanWindowUsage;
    week: KeyPlanWindowUsage;
    month: KeyPlanWindowUsage;
  };
};

const PLAN_KEY = (keyId: string) => `keyplan:${keyId}`;
const USED_KEY = (keyId: string, window: "h5" | "week" | "month", windowStart: number) =>
  `keyplan:used:${keyId}:${window}:${windowStart}`;

const WINDOW_SECONDS = {
  h5: 5 * 60 * 60,
  week: 7 * 24 * 60 * 60,
  month: 30 * 24 * 60 * 60,
} as const;

function currentWindowStart(windowSeconds: number): number {
  const nowSeconds = Math.floor(Date.now() / 1000);
  return Math.floor(nowSeconds / windowSeconds) * windowSeconds;
}

function normalizePlan(raw: unknown): KeyPlan {
  if (!raw || typeof raw !== "object") return {};
  const source = raw as Record<string, unknown>;
  const plan: KeyPlan = {};
  if (typeof source.h5 === "number" && source.h5 > 0) plan.h5 = source.h5;
  if (typeof source.week === "number" && source.week > 0) plan.week = source.week;
  if (typeof source.month === "number" && source.month > 0) plan.month = source.month;
  return plan;
}

export async function getKeyPlan(keyId: string): Promise<KeyPlan> {
  const redis = getRedis();
  const raw = await redis.get<KeyPlan>(PLAN_KEY(keyId));
  return normalizePlan(raw);
}

export async function setKeyPlan(keyId: string, plan: KeyPlan): Promise<void> {
  const redis = getRedis();
  const normalized = normalizePlan(plan);
  if (Object.keys(normalized).length === 0) {
    await redis.del(PLAN_KEY(keyId));
    return;
  }
  await redis.set(PLAN_KEY(keyId), normalized);
}

async function getWindowUsage(
  keyId: string,
  window: "h5" | "week" | "month",
  limit: number | null,
): Promise<KeyPlanWindowUsage> {
  const redis = getRedis();
  const windowSeconds = WINDOW_SECONDS[window];
  const windowStart = currentWindowStart(windowSeconds);
  const windowEnd = windowStart + windowSeconds;
  const usedKey = USED_KEY(keyId, window, windowStart);

  let used = 0;
  try {
    const raw = await redis.get<number>(usedKey);
    used = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  } catch {
    used = 0;
  }

  return { used, limit, windowStart, windowEnd };
}

/**
 * Check whether a key has enough remaining allowance in every configured
 * window for the estimated cost. Returns per-window usage/limit details.
 */
export async function checkKeyPlanAllowance(
  keyId: string,
  estimatedCost: number,
): Promise<KeyPlanAllowance> {
  const plan = await getKeyPlan(keyId);
  const [h5, week, month] = await Promise.all([
    getWindowUsage(keyId, "h5", plan.h5 ?? null),
    getWindowUsage(keyId, "week", plan.week ?? null),
    getWindowUsage(keyId, "month", plan.month ?? null),
  ]);

  const windows = { h5, week, month };

  if (plan.h5 !== undefined && h5.used + estimatedCost > plan.h5) {
    return { ok: false, reason: "5小时额度已用完", windows };
  }
  if (plan.week !== undefined && week.used + estimatedCost > plan.week) {
    return { ok: false, reason: "本周额度已用完", windows };
  }
  if (plan.month !== undefined && month.used + estimatedCost > plan.month) {
    return { ok: false, reason: "本月额度已用完", windows };
  }

  return { ok: true, windows };
}

/**
 * Record actual consumption against every configured window. Best-effort:
 * failures are logged but never thrown so settlement is not blocked.
 */
export async function recordKeyPlanUsage(keyId: string, cost: number): Promise<void> {
  if (!keyId || !Number.isFinite(cost) || cost <= 0) return;

  const redis = getRedis();
  const plan = await getKeyPlan(keyId);

  const windows: Array<{ window: "h5" | "week" | "month"; limit: number | undefined }> = [
    { window: "h5", limit: plan.h5 },
    { window: "week", limit: plan.week },
    { window: "month", limit: plan.month },
  ];

  for (const { window, limit } of windows) {
    if (limit === undefined) continue;
    const windowSeconds = WINDOW_SECONDS[window];
    const windowStart = currentWindowStart(windowSeconds);
    const usedKey = USED_KEY(keyId, window, windowStart);
    try {
      const next = await redis.incrbyfloat(usedKey, cost);
      // Attach TTL on the first increment of the window so old buckets expire.
      if (next === cost) {
        await redis.expire(usedKey, windowSeconds);
      }
    } catch (error) {
      console.warn(`[key-plan-store] record usage failed for ${keyId}:${window}`, error);
    }
  }
}

/**
 * Return the current window usage for a key without checking allowance.
 * Useful for admin/user dashboards.
 */
export async function getKeyPlanUsage(keyId: string): Promise<{
  plan: KeyPlan;
  windows: {
    h5: KeyPlanWindowUsage;
    week: KeyPlanWindowUsage;
    month: KeyPlanWindowUsage;
  };
}> {
  const plan = await getKeyPlan(keyId);
  const [h5, week, month] = await Promise.all([
    getWindowUsage(keyId, "h5", plan.h5 ?? null),
    getWindowUsage(keyId, "week", plan.week ?? null),
    getWindowUsage(keyId, "month", plan.month ?? null),
  ]);
  return { plan, windows: { h5, week, month } };
}
