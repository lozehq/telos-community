import { getRedis } from "@/lib/redis";
import {
  MEMBER_PLANS,
  getMemberPlanDef,
  type MemberPlan,
  type MemberPlanId,
} from "@/lib/member-plan-defs";

// Re-export the pure catalog so server code has a single import site, while
// client components import from "@/lib/member-plan-defs" (no server deps).
export { MEMBER_PLANS, getMemberPlanDef, type MemberPlan, type MemberPlanId };

/**
 * Account-level membership plans ("会员套餐").
 *
 * A plan is assigned to an ACCOUNT (not a single API key); every key the
 * account owns shares the plan's periodic credit windows. Each plan defines up
 * to three fixed-window credit limits (5h / week / month) plus a badge for the
 * UI.
 *
 * Redis layout:
 *   memberplan:<userId>                       -> planId (string)
 *   memberplan:used:<userId>:<window>:<ws>    -> consumed credits in current window
 *
 * <ws> is the window-start timestamp (seconds) aligned to the window length;
 * old windows self-expire via TTL.
 */

const PLAN_KEY = (userId: string) => `memberplan:${userId}`;
const USED_KEY = (
  userId: string,
  window: "h5" | "week" | "month",
  windowStart: number,
) => `memberplan:used:${userId}:${window}:${windowStart}`;

const WINDOW_SECONDS = {
  h5: 5 * 60 * 60,
  week: 7 * 24 * 60 * 60,
  month: 30 * 24 * 60 * 60,
} as const;

function currentWindowStart(windowSeconds: number): number {
  const nowSeconds = Math.floor(Date.now() / 1000);
  return Math.floor(nowSeconds / windowSeconds) * windowSeconds;
}

/**
 * Stored plan assignment. Legacy rows are a bare plan-id string (permanent);
 * new writes are JSON `{ planId, expiresAt }` where `expiresAt` is a ms epoch
 * or null (永久). An expired assignment reads as the free plan.
 */
export type AccountPlanAssignment = {
  planId: MemberPlanId;
  /** ms epoch, null = 永久 */
  expiresAt: number | null;
  /** null = 永久; 0 = 已过期 */
  daysRemaining: number | null;
  expired: boolean;
};

function parsePlanAssignment(
  raw: unknown,
): { planId: MemberPlanId; expiresAt: number | null } | null {
  const isKnownPlan = (id: unknown): id is MemberPlanId =>
    typeof id === "string" && MEMBER_PLANS.some((plan) => plan.id === id);
  // Legacy: bare plan id string.
  if (isKnownPlan(raw)) return { planId: raw, expiresAt: null };
  if (raw && typeof raw === "object") {
    const obj = raw as { planId?: unknown; expiresAt?: unknown };
    if (isKnownPlan(obj.planId)) {
      const expiresAt =
        typeof obj.expiresAt === "number" && Number.isFinite(obj.expiresAt)
          ? obj.expiresAt
          : null;
      return { planId: obj.planId, expiresAt };
    }
  }
  return null;
}

/** Full plan assignment for an account, with expiry resolved. */
export async function getAccountPlanAssignment(
  userId: string,
): Promise<AccountPlanAssignment> {
  const redis = getRedis();
  const raw = await redis.get<unknown>(PLAN_KEY(userId));
  const parsed = parsePlanAssignment(raw);
  if (!parsed) {
    return { planId: "free", expiresAt: null, daysRemaining: null, expired: false };
  }
  if (parsed.expiresAt !== null) {
    const msLeft = parsed.expiresAt - Date.now();
    if (msLeft <= 0) {
      // Expired: the account falls back to free until re-assigned.
      return {
        planId: "free",
        expiresAt: parsed.expiresAt,
        daysRemaining: 0,
        expired: true,
      };
    }
    return {
      planId: parsed.planId,
      expiresAt: parsed.expiresAt,
      daysRemaining: Math.ceil(msLeft / 86400_000),
      expired: false,
    };
  }
  return { planId: parsed.planId, expiresAt: null, daysRemaining: null, expired: false };
}

/** Get the account's current plan id (defaults to "free", expired → "free"). */
export async function getAccountPlanId(userId: string): Promise<MemberPlanId> {
  return (await getAccountPlanAssignment(userId)).planId;
}

/** Get the account's full plan definition. */
export async function getAccountPlan(userId: string): Promise<MemberPlan> {
  return getMemberPlanDef(await getAccountPlanId(userId));
}

/**
 * Assign a plan to an account. `durationDays` sets the membership validity:
 * a positive number = expires in that many days; null/0 = 永久;
 * omitted (undefined) = 保持账号现有有效期(改档位不重置时长)。
 * 已过期/不存在的分配没有可保留的时长,省略时视为永久。
 */
export async function setAccountPlan(
  userId: string,
  planId: MemberPlanId,
  options?: { durationDays?: number | null },
): Promise<MemberPlan> {
  const redis = getRedis();
  const plan = getMemberPlanDef(planId);
  const days = options?.durationDays;
  let expiresAt: number | null;
  if (typeof days === "number" && Number.isFinite(days) && days > 0) {
    expiresAt = Date.now() + days * 86400_000;
  } else if (days === undefined) {
    // 省略 = 保留当前有效期(改档位场景)。保留一个已过期的到期日会让
    // 新套餐立刻过期,所以过期/无分配时退化为永久。
    const current = await getAccountPlanAssignment(userId);
    expiresAt = current.expired ? null : current.expiresAt;
  } else {
    expiresAt = null;
  }
  await redis.set(PLAN_KEY(userId), { planId: plan.id, expiresAt });
  return plan;
}

/**
 * 按原样恢复一个历史套餐分配(撤销兑换用):直接写回 planId + expiresAt,
 * 不重新计算时长。expiresAt 已过期的分配会被读路径自然判为 Free。
 */
export async function restoreAccountPlan(
  userId: string,
  assignment: { planId: MemberPlanId; expiresAt: number | null },
): Promise<void> {
  const redis = getRedis();
  await redis.set(PLAN_KEY(userId), {
    planId: assignment.planId,
    expiresAt: assignment.expiresAt,
  });
}

export type PlanWindowUsage = {
  used: number;
  limit: number | null;
  windowStart: number;
  windowEnd: number;
};

async function getWindowUsage(
  userId: string,
  window: "h5" | "week" | "month",
  limit: number | null,
): Promise<PlanWindowUsage> {
  const redis = getRedis();
  const windowSeconds = WINDOW_SECONDS[window];
  const windowStart = currentWindowStart(windowSeconds);
  const windowEnd = windowStart + windowSeconds;
  const usedKey = USED_KEY(userId, window, windowStart);
  let used = 0;
  try {
    const raw = await redis.get<number>(usedKey);
    used = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  } catch {
    used = 0;
  }
  return { used, limit, windowStart, windowEnd };
}

export type AccountPlanAllowance = {
  ok: boolean;
  reason?: string;
  plan: MemberPlan;
  windows: { h5: PlanWindowUsage; week: PlanWindowUsage; month: PlanWindowUsage };
};

/**
 * Check whether an account has enough remaining allowance in every configured
 * window of its plan for the estimated cost.
 */
export async function checkAccountPlanAllowance(
  userId: string,
  estimatedCost: number,
): Promise<AccountPlanAllowance> {
  const plan = await getAccountPlan(userId);
  const [h5, week, month] = await Promise.all([
    getWindowUsage(userId, "h5", plan.h5 ?? null),
    getWindowUsage(userId, "week", plan.week ?? null),
    getWindowUsage(userId, "month", plan.month ?? null),
  ]);
  const windows = { h5, week, month };

  if (plan.h5 !== undefined && h5.used + estimatedCost > plan.h5) {
    return { ok: false, reason: "5小时额度已用完", plan, windows };
  }
  if (plan.week !== undefined && week.used + estimatedCost > plan.week) {
    return { ok: false, reason: "本周额度已用完", plan, windows };
  }
  if (plan.month !== undefined && month.used + estimatedCost > plan.month) {
    return { ok: false, reason: "本月额度已用完", plan, windows };
  }
  return { ok: true, plan, windows };
}

/**
 * Record actual consumption against every configured window of the account's
 * plan. Best-effort: failures are logged, never thrown.
 */
export async function recordAccountPlanUsage(
  userId: string,
  cost: number,
): Promise<void> {
  if (!userId || !Number.isFinite(cost) || cost <= 0) return;
  const redis = getRedis();
  const plan = await getAccountPlan(userId);

  const windows: Array<{ window: "h5" | "week" | "month"; limit: number | undefined }> = [
    { window: "h5", limit: plan.h5 },
    { window: "week", limit: plan.week },
    { window: "month", limit: plan.month },
  ];

  for (const { window, limit } of windows) {
    if (limit === undefined) continue;
    const windowSeconds = WINDOW_SECONDS[window];
    const windowStart = currentWindowStart(windowSeconds);
    const usedKey = USED_KEY(userId, window, windowStart);
    try {
      await redis.incrbyfloat(usedKey, cost);
      // Refresh the cleanup TTL on every write. The previous first-write guard
      // (`next === cost`) is float equality and can miss, leaving a TTL-less
      // key that never expires. Sliding expiry is safe: the window start is
      // part of the key, so billing windows still roll over by key name.
      await redis.expire(usedKey, windowSeconds);
    } catch (error) {
      console.warn(`[member-plan] record usage failed for ${userId}:${window}`, error);
    }
  }
}

/** Current window usage for an account's plan (for dashboards). */
export async function getAccountPlanUsage(userId: string): Promise<{
  plan: MemberPlan;
  windows: { h5: PlanWindowUsage; week: PlanWindowUsage; month: PlanWindowUsage };
}> {
  const plan = await getAccountPlan(userId);
  const [h5, week, month] = await Promise.all([
    getWindowUsage(userId, "h5", plan.h5 ?? null),
    getWindowUsage(userId, "week", plan.week ?? null),
    getWindowUsage(userId, "month", plan.month ?? null),
  ]);
  return { plan, windows: { h5, week, month } };
}

/**
 * The account's remaining plan allowance right now: the minimum headroom
 * across every configured window (a call must fit within ALL windows, so the
 * tightest window bounds the usable plan credit). Returns Infinity when the
 * plan has no windows configured (unlimited), 0 when any window is exhausted.
 */
export async function getPlanRemainingAllowance(userId: string): Promise<number> {
  const plan = await getAccountPlan(userId);
  const configured = (
    [
      ["h5", plan.h5],
      ["week", plan.week],
      ["month", plan.month],
    ] as const
  ).filter((entry): entry is ["h5" | "week" | "month", number] => typeof entry[1] === "number");

  if (configured.length === 0) return Number.POSITIVE_INFINITY;

  let tightest = Number.POSITIVE_INFINITY;
  for (const [window, limit] of configured) {
    const usage = await getWindowUsage(userId, window, limit);
    const remaining = Math.max(0, limit - usage.used);
    tightest = Math.min(tightest, remaining);
  }
  return tightest;
}
