"use client";

import { useState } from "react";
import { Check, ChevronRight, Copy } from "lucide-react";
import { AiBrandMark } from "@/components/ui/ai-brand-mark";
import { ModelStatusBars } from "@/components/models/model-status-bars";
import type { ModelStatus } from "@/lib/model-health";
import type { AiBrandId } from "@/data/ai-map-logos";
import { formatPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export type ModelCardData = {
  id: string;
  label: string;
  brandId: AiBrandId;
  provider: string;
  contextWindow: number;
  billing: "token" | "request";
  inputPrice?: number;
  outputPrice?: number;
  cachePrice?: number;
  requestPrice?: number;
  description?: string;
  health: {
    status: ModelStatus;
    latencyMs: number | null;
    throughputTps: number | null;
  };
};

function formatContext(tokens: number): string {
  if (!tokens) return "—";
  if (tokens >= 1_000_000) return `${Math.round(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(tokens);
}

export function ModelCard({ model }: { model: ModelCardData }) {
  const [copied, setCopied] = useState(false);

  async function copyModelId() {
    try {
      await navigator.clipboard.writeText(model.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard may be unavailable; ignore
    }
  }

  const isRequestBilling = model.billing === "request";

  return (
    <div className="flex flex-col rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm transition hover:border-neutral-300 hover:shadow-md">
      {/* header: logo + name + price line */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="size-9 shrink-0">
            <AiBrandMark brandId={model.brandId} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-neutral-900">
              {model.label}
            </p>
            <p className="mt-0.5 text-xs text-neutral-500">
              {isRequestBilling ? (
                <span className="font-medium text-neutral-700">
                  {formatPrice(model.requestPrice)} / 请求
                </span>
              ) : (
                <>
                  <span>输入 </span>
                  <span className="font-medium text-neutral-700">
                    {formatPrice(model.inputPrice)}
                  </span>
                  <span>　输出 </span>
                  <span className="font-medium text-neutral-700">
                    {formatPrice(model.outputPrice)}
                  </span>
                  {model.cachePrice ? (
                    <>
                      <span>　缓存 </span>
                      <span className="font-medium text-neutral-700">
                        {formatPrice(model.cachePrice)}
                      </span>
                    </>
                  ) : null}
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={copyModelId}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-800"
            title="复制模型 ID"
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-600" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </button>
          <span className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs text-neutral-400">
            详情
            <ChevronRight className="size-3.5" />
          </span>
        </div>
      </div>

      {/* description */}
      <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-sm leading-6 text-neutral-500">
        {model.description?.trim() || "暂无描述。"}
      </p>

      {/* footer meta row */}
      <div className="mt-4 flex items-end justify-between gap-3 border-t border-neutral-100 pt-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs">
            <span className="font-medium text-neutral-500">default</span>
            <span
              className={cn(
                "font-medium",
                isRequestBilling ? "text-fuchsia-600" : "text-sky-600",
              )}
            >
              {isRequestBilling ? "按次计费" : "按量计费"}
            </span>
          </p>
          <p className="mt-1 truncate text-xs text-neutral-400">
            {model.provider}　{formatContext(model.contextWindow)}
          </p>
        </div>

        <div className="flex shrink-0 items-end gap-4 text-center">
          <div>
            <p className="text-[10px] text-neutral-400">延迟</p>
            <p className="text-xs font-medium text-neutral-700">
              {model.health.latencyMs != null
                ? `${model.health.latencyMs}ms`
                : "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-neutral-400">吞吐</p>
            <p className="text-xs font-medium text-neutral-700">
              {model.health.throughputTps != null
                ? `${model.health.throughputTps}t/s`
                : "—"}
            </p>
          </div>
          <div className="flex flex-col items-center">
            <p className="text-[10px] text-neutral-400">状态</p>
            <ModelStatusBars status={model.health.status} className="mt-1" />
          </div>
        </div>
      </div>
    </div>
  );
}
