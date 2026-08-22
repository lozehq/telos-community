"use client";

import { useState } from "react";
import { IntelligenceLeaderboard } from "@/components/models/intelligence-leaderboard";
import { UsageLeaderboard } from "@/components/models/usage-leaderboard";
import { cn } from "@/lib/utils";

/**
 * 模型广场左栏排行榜:本站消耗(真实调用数据)与全球智能(第三方基准)双榜切换。
 * 默认展示本站消耗 —— 这是平台自己的数据,对潜在用户最有说服力。
 */
export function ModelsLeaderboardTabs() {
  const [tab, setTab] = useState<"usage" | "intel">("usage");

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          {tab === "usage" ? "本站消耗排行榜" : "全球智能排行榜 · Top 20"}
        </h2>
        <div className="inline-flex rounded-full border border-border bg-card p-0.5 text-xs">
          {(
            [
              { key: "usage", label: "本站消耗" },
              { key: "intel", label: "全球智能" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "rounded-full px-3 py-1 font-medium transition-colors",
                tab === item.key
                  ? "bg-neutral-900 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {tab === "usage" ? <UsageLeaderboard /> : <IntelligenceLeaderboard />}
    </section>
  );
}
