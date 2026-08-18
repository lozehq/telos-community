"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Coins, Cpu, Layers } from "lucide-react";
import { TrendChart, BreakdownBars } from "@/components/ui/chart";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCredits, formatPrice } from "@/lib/pricing";
import type { UsageData } from "@/components/account/account-dashboard";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
}

/** Rows shown before the "expand" toggle; the full list scrolls in place. */
const LIST_PREVIEW_COUNT = 5;
const LIST_EXPANDED_MAX_HEIGHT = "max-h-[320px]";

function MiniStat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  // Flat KPI: big number + small label, no box — the card itself is the frame.
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight text-foreground">
        {value}
      </p>
    </div>
  );
}

/**
 * Usage analytics as ONE consolidated card: quick stats on top, the token/cost
 * trend and per-model split in the middle, and per-key + recent calls at the
 * bottom — all inside a single card instead of five scattered blocks.
 * Presentational only; data is fetched once by AccountDashboard.
 */
export function AccountUsage({
  usage,
  loading,
}: {
  usage: UsageData | null;
  loading: boolean;
}) {
  const [showAllKeys, setShowAllKeys] = useState(false);
  const [showAllRecent, setShowAllRecent] = useState(false);

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">用量分析</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-[220px] w-full" />
        </CardContent>
      </Card>
    );
  }
  if (!usage) return null;

  const weeklyTokens = usage.daily.reduce((sum, day) => sum + day.tokens, 0);
  const weeklyCost = usage.daily.reduce((sum, day) => sum + day.cost, 0);
  // Call total from the per-user daily aggregates (not the capped log/per-key
  // rollup, which plateaued at the log size and undercounted real volume).
  const weeklyCalls = usage.daily.reduce((sum, day) => sum + (day.calls ?? 0), 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">用量分析</CardTitle>
        <CardDescription>近 7 日 token、消耗与调用明细</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* quick stats */}
        <div className="grid grid-cols-3 gap-6">
          <MiniStat
            icon={<Cpu className="size-3.5" />}
            label="近 7 日 Token"
            value={formatNumber(weeklyTokens)}
          />
          <MiniStat
            icon={<Coins className="size-3.5" />}
            label="近 7 日消耗"
            value={formatCredits(weeklyCost)}
          />
          <MiniStat
            icon={<Layers className="size-3.5" />}
            label="近 7 日调用"
            value={`${formatNumber(weeklyCalls)} 次`}
          />
        </div>

        {/* trend + model split */}
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              用量趋势
            </p>
            <TrendChart
              data={usage.daily}
              series={[
                { key: "tokens", label: "Token" },
                { key: "cost", label: "消耗" },
              ]}
              height={220}
              showLegend
            />
          </div>
          <div className="lg:col-span-2">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              按模型消耗
            </p>
            <BreakdownBars
              data={usage.costByModel.map((item) => ({
                name: item.model,
                value: Number(item.cost.toFixed(4)),
              }))}
              height={220}
              format="credits"
            />
          </div>
        </div>

        {/* per-key + recent calls */}
        <div className="grid gap-6 border-t border-border pt-5 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              按密钥用量
            </p>
            {usage.perKey.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                暂无调用记录
              </p>
            ) : (
              <>
                <div
                  className={
                    showAllKeys
                      ? `divide-y divide-border overflow-y-auto pr-1 ${LIST_EXPANDED_MAX_HEIGHT}`
                      : "divide-y divide-border"
                  }
                >
                  {(showAllKeys
                    ? usage.perKey
                    : usage.perKey.slice(0, LIST_PREVIEW_COUNT)
                  ).map((key) => (
                    <div
                      key={key.keyPrefix}
                      className="flex items-center justify-between py-2.5"
                    >
                      <span className="font-mono text-xs text-foreground">
                        {key.keyPrefix}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {formatNumber(key.calls)} 次 · {formatNumber(key.tokens)}{" "}
                        tok · {formatCredits(key.cost)}
                      </span>
                    </div>
                  ))}
                </div>
                {usage.perKey.length > LIST_PREVIEW_COUNT ? (
                  <button
                    type="button"
                    onClick={() => setShowAllKeys((value) => !value)}
                    className="mt-2 flex w-full items-center justify-center gap-1 rounded-md py-1.5 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    {showAllKeys ? (
                      <>
                        收起
                        <ChevronUp className="size-3.5" />
                      </>
                    ) : (
                      <>
                        展开全部（{usage.perKey.length} 个密钥）
                        <ChevronDown className="size-3.5" />
                      </>
                    )}
                  </button>
                ) : null}
              </>
            )}
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              最近调用
            </p>
            {usage.recent.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                暂无调用记录
              </p>
            ) : (
              <>
                <div
                  className={
                    showAllRecent
                      ? `divide-y divide-border overflow-y-auto pr-1 ${LIST_EXPANDED_MAX_HEIGHT}`
                      : "divide-y divide-border"
                  }
                >
                  {(showAllRecent
                    ? usage.recent
                    : usage.recent.slice(0, LIST_PREVIEW_COUNT)
                  ).map((call, index) => {
                    // 缓存节省估算:命中缓存的 token 按(输入价-缓存价)差值计费,
                    // 即相对全量按输入价计费省下的部分(已含账号倍率)。
                    const pricing = usage.modelPricing?.[call.model];
                    const cacheSaving =
                      call.cachedTokens > 0 &&
                      pricing?.yours.inputPrice !== undefined &&
                      pricing?.yours.cachePrice !== undefined &&
                      pricing.yours.inputPrice > pricing.yours.cachePrice
                        ? (call.cachedTokens / 1_000_000) *
                          (pricing.yours.inputPrice - pricing.yours.cachePrice)
                        : 0;
                    return (
                      <div key={index} className="py-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs text-foreground">
                            {call.model}
                          </span>
                          <span className="text-xs font-medium tabular-nums text-foreground">
                            {formatCredits(call.cost)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="flex flex-wrap items-center gap-1.5">
                            入 {formatNumber(call.inputTokens)}
                            {call.cachedTokens > 0 ? (
                              <> · 缓存 {formatNumber(call.cachedTokens)}</>
                            ) : null}{" "}
                            · 出 {formatNumber(call.outputTokens)}
                            {call.totalTokens > 0 && call.cost > 0 ? (
                              <span
                                className="text-muted-foreground/70 tabular-nums"
                                title="本次调用的等效单价 = 实扣 ÷ 总token × 1M(已含你的账号倍率)"
                              >
                                ≈
                                {formatPrice(
                                  (call.cost / call.totalTokens) * 1_000_000,
                                )}
                                /M
                              </span>
                            ) : null}
                            {cacheSaving > 0 ? (
                              <span
                                className="rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-emerald-600"
                                title="命中缓存的 token 按缓存价(约输入价 1 折)计费,这是相对全量输入价省下的金额"
                              >
                                缓存省 {formatCredits(cacheSaving)}
                              </span>
                            ) : null}
                          </span>
                          <span>{formatTime(call.ts)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {usage.recent.length > LIST_PREVIEW_COUNT ? (
                  <button
                    type="button"
                    onClick={() => setShowAllRecent((value) => !value)}
                    className="mt-2 flex w-full items-center justify-center gap-1 rounded-md py-1.5 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    {showAllRecent ? (
                      <>
                        收起
                        <ChevronUp className="size-3.5" />
                      </>
                    ) : (
                      <>
                        展开全部（{usage.recent.length} 条）
                        <ChevronDown className="size-3.5" />
                      </>
                    )}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
