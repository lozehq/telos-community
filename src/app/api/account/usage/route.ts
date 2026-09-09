import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  getQuota,
  getPaidQuota,
  getUsageLog,
  getUserDailyUsage,
  getUserCostBreakdownByModel,
} from "@/lib/quota-store";
import { getModelConfigs } from "@/lib/api-config-store";
import {
  getAccountPlanAssignment,
  getAccountPlanUsage,
} from "@/lib/member-plan-store";
import { getAccountRate } from "@/lib/usage-rate-store";
import { getUnlimitedUntil } from "@/lib/unlimited-store";
import { notifyOnce } from "@/lib/notification-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Per-account usage detail for the personal center: quota snapshot, recent
 * calls, per-model cost breakdown, and a per-day token/cost/call trend.
 * Stats are read from per-user daily aggregate keys (accurate for any call
 * volume), not reconstructed from the capped rolling log. Authenticated —
 * only ever returns the caller's data.
 */

export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  try {
    const userId = currentUser.id;
    // Log is only needed for the "recent calls" list + per-key rollup now;
    // the 7-day totals/trend come from the per-user daily aggregates.
    const [quota, paid, log, dailyPoints, models] = await Promise.all([
      getQuota(userId),
      getPaidQuota(userId),
      getUsageLog(userId, 40),
      getUserDailyUsage(userId, 7),
      getModelConfigs(),
    ]);

    // Per-model cost breakdown over the last 7 days from the per-user buckets.
    // Union the catalog with any models present in the recent log so a model
    // that was later removed from the catalog still shows up.
    const modelIds = [
      ...new Set([
        ...models.map((model) => model.id),
        ...log.map((entry) => entry.model),
      ]),
    ];
    const costByModel = await getUserCostBreakdownByModel(userId, modelIds, 7);

    // Per-day trend (accurate, from per-user daily aggregates).
    const daily = dailyPoints.map((point) => ({
      label: point.label,
      tokens: point.tokens,
      cost: Number(point.cost.toFixed(5)),
      calls: point.calls,
    }));

    // Per-key rollup from the log (keyPrefix -> calls/tokens/cost).
    const perKey = new Map<
      string,
      { keyPrefix: string; calls: number; tokens: number; cost: number }
    >();
    for (const entry of log) {
      const key = entry.keyPrefix || entry.keyId || "未知密钥";
      const existing = perKey.get(key) ?? {
        keyPrefix: key,
        calls: 0,
        tokens: 0,
        cost: 0,
      };
      existing.calls += 1;
      existing.tokens += entry.totalTokens;
      existing.cost += entry.cost;
      perKey.set(key, existing);
    }

    const recent = log.slice(0, 20).map((entry) => ({
      ts: entry.ts,
      model: entry.model,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      totalTokens: entry.totalTokens,
      cachedTokens: entry.cachedTokens ?? 0,
      cost: entry.cost,
      keyPrefix: entry.keyPrefix ?? "",
    }));

    // Account-level membership plan + current window usage + 有效期. All keys
    // owned by the account share this plan, so a single account-level rollup
    // replaces the old per-key plan display.
    const [accountPlan, assignment, accountRate, unlimitedUntil] =
      await Promise.all([
        getAccountPlanUsage(userId),
        getAccountPlanAssignment(userId),
        getAccountRate(userId),
        getUnlimitedUntil(userId),
      ]);

    // 我用过的模型的价格对照(平台价 vs 我的实价 = 平台价 × 账号倍率),
    // 供"我的价格"区块与最近调用的缓存节省估算使用。
    const usedModelIds = new Set(
      costByModel.filter((item) => item.cost > 0).map((item) => item.id),
    );
    const scale = (value: number | undefined) =>
      typeof value === "number" && Number.isFinite(value)
        ? Math.round(value * accountRate * 10000) / 10000
        : value;
    const modelPricing = Object.fromEntries(
      models
        .filter((model) => usedModelIds.has(model.id))
        .map((model) => [
          model.id,
          {
            label: model.label,
            platform: {
              inputPrice: model.inputPrice,
              outputPrice: model.outputPrice,
              cachePrice: model.cachePrice,
              requestPrice: model.requestPrice,
            },
            yours: {
              inputPrice: scale(model.inputPrice),
              outputPrice: scale(model.outputPrice),
              cachePrice: scale(model.cachePrice),
              requestPrice: scale(model.requestPrice),
            },
          },
        ]),
    );

    // 套餐到期提醒:剩 ≤3 天每天提醒一次;已过期通知一次(30 天去重)。
    // notifyOnce 自带 SET+EX 去重,这里每次调用只是一次廉价 GET。
    if (assignment.expired) {
      await notifyOnce(userId, "plan-expired", 30 * 24 * 3600, {
        type: "plan",
        title: "会员套餐已到期",
        body: "你的付费套餐已到期,已自动回落到 Free 套餐。如需继续使用更高额度请联系管理员续期。",
        href: "/account",
      });
    } else if (
      assignment.planId !== "free" &&
      assignment.daysRemaining !== null &&
      assignment.daysRemaining <= 3
    ) {
      await notifyOnce(
        userId,
        `plan-expiring-${assignment.daysRemaining}`,
        20 * 3600,
        {
          type: "plan",
          title: "会员套餐即将到期",
          body: `你的「${accountPlan.plan.label}」套餐还剩 ${assignment.daysRemaining} 天到期,到期后自动回落 Free。`,
          href: "/account",
        },
      );
    }

    return NextResponse.json({
      quota,
      grants: quota.grants,
      paid,
      unlimitedUntil: unlimitedUntil > Date.now() ? unlimitedUntil : null,
      isAdmin: currentUser.isAdmin,
      daily,
      costByModel: costByModel.map((item) => ({
        model: item.id,
        cost: item.cost,
        tokens: item.tokens,
      })),
      perKey: [...perKey.values()].sort((a, b) => b.cost - a.cost),
      accountPlan: {
        planId: accountPlan.plan.id,
        plan: accountPlan.plan,
        windows: accountPlan.windows,
        daysRemaining: assignment.daysRemaining,
        expired: assignment.expired,
      },
      // 倍率数值仅管理员可见,普通用户的响应里直接不带这个字段。
      accountRate: currentUser.isAdmin ? accountRate : undefined,
      modelPricing,
      recent,
    });
  } catch (error) {
    console.error("[api/account/usage] failed", error);
    return NextResponse.json({ error: "获取用量失败" }, { status: 500 });
  }
}
