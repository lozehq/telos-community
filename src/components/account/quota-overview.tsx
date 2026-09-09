"use client";

import { useEffect, useState } from "react";
import { Gauge, Infinity as InfinityIcon, Wallet } from "lucide-react";
import { MemberPlanBadge } from "@/components/member-plan-badge";
import { RechargeEntry } from "@/components/account/recharge-entry";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCredits } from "@/lib/pricing";
import { formatDurationSeconds } from "@/lib/redemption-defs";
import { cn } from "@/lib/utils";
import type { PlanWindowUsage, UsageData } from "@/components/account/account-dashboard";

function usageBarColor(percent: number): string {
  return percent > 90 ? "bg-destructive" : "bg-brand";
}

function PlanWindowBar({
  label,
  window,
}: {
  label: string;
  window: PlanWindowUsage;
}) {
  if (window.limit === null) return null;
  const percent =
    window.limit > 0 ? Math.min(100, (window.used / window.limit) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">已用 {Math.round(percent)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-background/70">
        <div
          className={cn("h-full rounded-full", usageBarColor(percent))}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Quota hero band — the single visual anchor of the account page. Renders the
 * remaining-credit number big (fintech balance style) on a soft tinted panel,
 * with membership plan windows beside it. Intentionally NOT a bordered card:
 * the page already has two cards below (keys, usage), so this band stays flat.
 */
export function QuotaOverview({
  usage,
  loading,
}: {
  usage: UsageData | null;
  loading: boolean;
}) {
  const quota = usage?.quota ?? null;
  const plan = usage?.accountPlan ?? null;
  const paid = usage?.paid ?? null;
  const usedPercent =
    quota && quota.limitCredits > 0
      ? Math.min(100, (quota.usedCredits / quota.limitCredits) * 100)
      : 0;

  const hasPlanWindow =
    plan &&
    (plan.windows.h5.limit !== null ||
      plan.windows.week.limit !== null ||
      plan.windows.month.limit !== null);

  // 活动额度包 / 无限体验卡(兑换码发放)的展示数据。
  // now 初始为 0(渲染期不调 Date.now),挂载后立即校准并每 30s 刷新。
  const [now, setNow] = useState(0);
  useEffect(() => {
    const run = async () => {
      await Promise.resolve();
      setNow(Date.now());
    };
    void run();
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const grants = usage?.grants ?? [];
  const grantRemainingTotal = grants.reduce((sum, g) => sum + g.remaining, 0);
  const expiringGrants = grants.filter(
    (g) => g.expiresAt !== null && g.remaining > 0,
  );
  const soonestExpiry = expiringGrants.reduce(
    (min, g) => Math.min(min, g.expiresAt ?? Number.POSITIVE_INFINITY),
    Number.POSITIVE_INFINITY,
  );
  const grantsLine =
    grantRemainingTotal > 0
      ? `含活动额度 ${formatCredits(grantRemainingTotal)}${
          expiringGrants.length > 0 && Number.isFinite(soonestExpiry)
            ? `,最早 ${formatDurationSeconds(
                Math.max(1, Math.ceil((soonestExpiry - now) / 1000)),
              )} 后到期,先扣最快到期的`
            : "(永久)"
        }`
      : null;
  // now 尚未校准时(0):服务端已保证只下发生效中的 unlimitedUntil,直接信任。
  const unlimitedUntil =
    usage?.unlimitedUntil && (now === 0 || usage.unlimitedUntil > now)
      ? usage.unlimitedUntil
      : null;

  if (loading) {
    return (
      <section className="rounded-2xl bg-secondary/50 px-6 py-6 sm:px-8">
        <div className="flex flex-wrap justify-between gap-8">
          <div className="space-y-3">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-10 w-40" />
            <Skeleton className="h-2 w-56" />
          </div>
          <div className="w-full max-w-xs space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl bg-secondary/50 px-6 py-6 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        {/* Balance: the number users come for */}
        <div className="min-w-56">
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Gauge className="size-3.5" />
            免费额度 · 永久累计
            {plan ? <MemberPlanBadge planId={plan.planId} size="xs" /> : null}
            {usage?.isAdmin && usage?.accountRate !== undefined ? (
              <span
                className="rounded-full border border-border px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground"
                title="实际扣费 = 平台单价 × 账号倍率(仅管理员可见倍率数值)"
              >
                倍率 ×{usage.accountRate}
              </span>
            ) : null}
          </p>
          <p className="mt-2 text-4xl font-semibold tabular-nums tracking-tight text-foreground">
            {quota ? formatCredits(quota.remainingCredits) : "—"}
            <span className="ml-2 text-base font-normal text-muted-foreground">
              剩余
            </span>
          </p>
          <div className="mt-4 h-1.5 w-full max-w-72 overflow-hidden rounded-full bg-background/70">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                usageBarColor(usedPercent),
              )}
              style={{ width: `${usedPercent}%` }}
            />
          </div>
          <p className="mt-2 text-xs tabular-nums text-muted-foreground">
            已用 {quota ? formatCredits(quota.usedCredits) : "—"} / 总额{" "}
            {quota ? formatCredits(quota.limitCredits) : "—"} ·
            先扣免费额度，用完再扣会员套餐
          </p>
          {unlimitedUntil ? (
            <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              <InfinityIcon className="size-3" />
              无限额度体验中 ·{" "}
              {new Date(unlimitedUntil).toLocaleTimeString("zh-CN", {
                timeZone: "Asia/Shanghai",
                hour12: false,
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              截止,期间不扣额度
            </p>
          ) : null}
          {now > 0 && grantsLine ? (
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {grantsLine}
            </p>
          ) : null}
        </div>

        {/* 付费额度（充值余额；优先于免费扣减） */}
        {paid && paid.paidLimitCredits > 0 ? (
          <div className="min-w-48">
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <Wallet className="size-3.5" />
              付费额度 · 充值余额
            </p>
            <p className="mt-2 text-4xl font-semibold tabular-nums tracking-tight text-foreground">
              {formatCredits(paid.paidRemainingCredits)}
              <span className="ml-2 text-base font-normal text-muted-foreground">
                剩余
              </span>
            </p>
            <p className="mt-2 text-xs tabular-nums text-muted-foreground">
              已用 {formatCredits(paid.paidUsedCredits)} / 充值{" "}
              {formatCredits(paid.paidLimitCredits)} · 优先扣付费额度
            </p>
          </div>
        ) : null}

        {/* Membership plan periodic windows */}
        <div className="w-full sm:max-w-xs sm:flex-none">
          <p className="text-xs text-muted-foreground">
            Coding Plan · {plan?.plan.label ?? "Free"}
            {plan
              ? plan.expired
                ? " · 已过期(回落 Free)"
                : plan.daysRemaining === null || plan.daysRemaining === undefined
                  ? " · 永久"
                  : ` · 剩 ${plan.daysRemaining} 天`
              : ""}{" "}
            · 到点自动重置
          </p>
          {hasPlanWindow ? (
            <div className="mt-3 space-y-2.5">
              <PlanWindowBar label="5 小时" window={plan.windows.h5} />
              <PlanWindowBar label="本周" window={plan.windows.week} />
              <PlanWindowBar label="本月" window={plan.windows.month} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              当前套餐无周期限额
            </p>
          )}
        </div>

        {/* 充值入口:微信扫码充值 */}
        <RechargeEntry />
      </div>
    </section>
  );
}
