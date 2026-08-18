"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Minus,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { AiBrandMark } from "@/components/ui/ai-brand-mark";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { LeaderboardPayload } from "@/lib/leaderboard-store";

const REFRESH_INTERVAL_MS = 60_000;

function formatRelativeMinutes(fetchedAt: number): string {
  if (!fetchedAt) return "未知";
  const diffMs = Date.now() - fetchedAt;
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function TrendIcon({ trend }: { trend: string }) {
  if (trend === "up") {
    return <TrendingUp className="size-4 text-emerald-600" aria-label="上升" />;
  }
  if (trend === "down") {
    return <TrendingDown className="size-4 text-red-500" aria-label="下降" />;
  }
  return <Minus className="size-4 text-muted-foreground" aria-label="持平" />;
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  if (normalized === "good") {
    return <Badge variant="success">正常</Badge>;
  }
  if (normalized === "degraded" || normalized === "warning") {
    return <Badge variant="warning">降级</Badge>;
  }
  if (normalized === "critical" || normalized === "down") {
    return <Badge variant="danger">严重降级</Badge>;
  }
  return <Badge variant="secondary">{status}</Badge>;
}

function rankBadgeClass(rank: number): string {
  if (rank === 1) return "bg-amber-100 text-amber-800 border-amber-200";
  if (rank === 2) return "bg-slate-100 text-slate-700 border-slate-200";
  if (rank === 3) return "bg-orange-100 text-orange-700 border-orange-200";
  return "bg-muted text-muted-foreground border-border";
}

function scoreBarClass(score: number): string {
  if (score >= 70) return "bg-emerald-500";
  if (score >= 55) return "bg-sky-500";
  if (score >= 40) return "bg-amber-500";
  return "bg-red-500";
}

export function IntelligenceLeaderboard() {
  const [payload, setPayload] = useState<LeaderboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/leaderboard", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as LeaderboardPayload;
        if (!cancelled && data && Array.isArray(data.entries)) {
          setPayload(data);
        }
      } catch {
        // keep last known payload on transient failure
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    const timer = setInterval(load, REFRESH_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (isLoading && !payload) {
    return (
      <div className="rounded-2xl border border-border bg-card p-5">
        <div className="h-6 w-48 animate-pulse rounded bg-secondary" />
        <div className="mt-5 space-y-3">
          {Array.from({ length: 8 }).map((_, index) => (
            <div
              key={index}
              className="h-12 animate-pulse rounded-xl bg-secondary"
            />
          ))}
        </div>
      </div>
    );
  }

  if (!payload || payload.entries.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
        排行榜数据暂时不可用，请稍后再来。
      </div>
    );
  }

  const { entries, globalIndex, alerts, fetchedAt, stale } = payload;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {/* header strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {globalIndex ? (
            <span className="inline-flex items-center gap-2 text-sm">
              <Activity className="size-4 text-emerald-600" />
              <span className="text-muted-foreground">全球智能指数</span>
              <span className="text-lg font-semibold tabular-nums text-foreground">
                {globalIndex.score}
              </span>
              <span className="text-xs text-muted-foreground">
                {globalIndex.performingWell}/{globalIndex.totalModels} 表现正常
              </span>
            </span>
          ) : null}
          {alerts.length > 0 ? (
            <span
              className="inline-flex items-center gap-1.5 text-sm text-amber-600"
              title={alerts
                .map((alert) => `${alert.name}: ${alert.issue}`)
                .join("\n")}
            >
              <AlertTriangle className="size-4" />
              {alerts.length} 条活跃告警
            </span>
          ) : null}
        </div>
        <span className="text-xs text-muted-foreground">
          {stale ? "数据暂存（上游更新中）· " : ""}
          更新于 {formatRelativeMinutes(fetchedAt)}
        </span>
      </div>

      {/* ranking rows */}
      <ol className="divide-y divide-border">
        {entries.map((entry) => (
          <li
            key={entry.modelId}
            className="flex items-center gap-3 px-5 py-3 transition hover:bg-muted/40 sm:gap-4"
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
                {entry.displayName}
              </span>
              <span className="block text-xs text-muted-foreground">
                {entry.provider}
              </span>
            </span>

            <span
              className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-secondary xl:block"
              title={
                entry.confidenceLower !== null &&
                entry.confidenceUpper !== null
                  ? `95% 置信区间 ${entry.confidenceLower}–${entry.confidenceUpper}`
                  : undefined
              }
            >
              <span
                className={cn(
                  "block h-full rounded-full transition-all",
                  scoreBarClass(entry.score),
                )}
                style={{ width: `${Math.min(100, entry.score)}%` }}
              />
            </span>

            <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">
              {entry.score}
            </span>

            <span className="flex w-6 shrink-0 justify-center">
              <TrendIcon trend={entry.trend} />
            </span>

            <span className="hidden w-16 shrink-0 justify-end sm:flex">
              <StatusBadge status={entry.status} />
            </span>
          </li>
        ))}
      </ol>

      {/* footer */}
      <div className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
        数据来源{" "}
        <a
          href="https://aistupidlevel.info/"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-foreground underline"
        >
          aistupidlevel.info
        </a>{" "}
        公开基准测试，每小时金丝雀测试、每 4 小时全量评测，分数为 0–100 综合表现分。
      </div>
    </section>
  );
}
