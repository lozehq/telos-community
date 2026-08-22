"use client";

import { useCallback, useEffect, useState } from "react";
import { Flame } from "lucide-react";
import { AiBrandMark } from "@/components/ui/ai-brand-mark";
import type { AiBrandId } from "@/data/ai-map-logos";
import { cn } from "@/lib/utils";

type UsageEntry = {
  rank: number;
  modelId: string;
  label: string;
  brandId: AiBrandId;
  provider: string;
  tokens: number;
  prevTokens: number;
  trendPct: number | null;
};

type Payload = {
  days: number;
  entries: UsageEntry[];
};

const REFRESH_INTERVAL_MS = 60_000;

/** token 量紧凑格式化:1.2k / 45.0M / 6.14B。 */
function formatTokens(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

function rankBadgeClass(rank: number): string {
  if (rank === 1) return "bg-amber-100 text-amber-800 border-amber-200";
  if (rank === 2) return "bg-slate-100 text-slate-700 border-slate-200";
  if (rank === 3) return "bg-orange-100 text-orange-700 border-orange-200";
  return "bg-muted text-muted-foreground border-border";
}

/** 趋势徽标:↑ 绿 / ↓ 红 / 上期无数据显示 new。 */
function TrendBadge({ trendPct }: { trendPct: number | null }) {
  if (trendPct === null) {
    return (
      <span className="text-xs font-medium text-sky-600">new</span>
    );
  }
  const up = trendPct >= 0;
  const abs = Math.abs(trendPct);
  const text = abs >= 100 ? `${Math.round(abs)}%` : `${abs.toFixed(1)}%`;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium tabular-nums",
        up ? "text-emerald-600" : "text-red-500",
      )}
    >
      {up ? "↑" : "↓"}
      {text}
    </span>
  );
}

/**
 * 本站模型 token 消耗排行榜(OpenRouter 风格):排名 + 品牌 logo + 模型/厂商 +
 * 消耗量 + 环比趋势。数据来自本站 API 实际调用(结算时按 UTC 日期聚合),
 * 每分钟自动刷新。
 */
export function UsageLeaderboard() {
  const [days, setDays] = useState<7 | 30>(7);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async (windowDays: number) => {
    try {
      const response = await fetch(
        `/api/models/usage-leaderboard?days=${windowDays}`,
        { cache: "no-store" },
      );
      if (!response.ok) return;
      const data = (await response.json()) as Payload;
      if (data && Array.isArray(data.entries)) {
        setPayload(data);
      }
    } catch {
      // 瞬时失败保留旧数据
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await load(days);
    };
    void run();
    const timer = setInterval(() => void run(), REFRESH_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [days, load]);

  const entries = payload?.entries ?? [];
  const windowTotal = entries.reduce((sum, entry) => sum + entry.tokens, 0);

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {/* header:窗口切换 + 窗口总量 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="inline-flex rounded-full border border-border bg-secondary/60 p-0.5 text-xs">
          {([7, 30] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setDays(option)}
              className={cn(
                "rounded-full px-3 py-1 font-medium transition-colors",
                days === option
                  ? "bg-neutral-900 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              近 {option} 天
            </button>
          ))}
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Flame className="size-3.5 text-orange-500" />
          窗口共 {formatTokens(windowTotal)} Token
        </span>
      </div>

      {/* 排行 */}
      {isLoading && !payload ? (
        <div className="space-y-3 p-5">
          {Array.from({ length: 8 }).map((_, index) => (
            <div
              key={index}
              className="h-12 animate-pulse rounded-xl bg-secondary"
            />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="px-6 py-12 text-center text-sm text-muted-foreground">
          该窗口还没有消耗数据 —— 调一次 API 就会上榜。
        </div>
      ) : (
        <ol className="divide-y divide-border">
          {entries.map((entry) => (
            <li
              key={entry.modelId}
              className="flex items-center gap-3 px-5 py-3 transition hover:bg-muted/40"
              title={`上期 ${formatTokens(entry.prevTokens)} Token`}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
                  rankBadgeClass(entry.rank),
                )}
              >
                {entry.rank}
              </span>
              <span className="size-8 shrink-0">
                <AiBrandMark brandId={entry.brandId} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">
                  {entry.label}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {entry.provider}
                </span>
              </span>
              <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">
                {formatTokens(entry.tokens)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  Token
                </span>
              </span>
              <span className="flex w-16 shrink-0 justify-end">
                <TrendBadge trendPct={entry.trendPct} />
              </span>
            </li>
          ))}
        </ol>
      )}

      {/* footer:统计口径 */}
      <div className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
        本站 API 实际调用的 token 总量(输入+输出+缓存),按 UTC 日期聚合;趋势为
        本期 vs 上一等长窗口的环比。每分钟更新。
      </div>
    </section>
  );
}
