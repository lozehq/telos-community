"use client";

import { useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { AiBrandMark } from "@/components/ui/ai-brand-mark";
import { ModelStatusBars } from "@/components/models/model-status-bars";
import type { ModelStatus } from "@/lib/model-health";
import type { ModelPricingBreakdown } from "@/lib/models-view";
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
  /** 缓存省钱开关:false 时缓存 token 按输入价计费,卡片不展示缓存价。 */
  cacheEnabled?: boolean;
  description?: string;
  /** 价格构成:厂商基准 × 平台倍率 = 平台单价 × 账号倍率 = 我的实价。 */
  pricing?: ModelPricingBreakdown;
  health: {
    status: ModelStatus;
    latencyMs: number | null;
    throughputTps: number | null;
  };
  callStats?: {
    lastHour: number;
    last24h: number;
    last7d: number;
  };
};

function formatContext(tokens: number): string {
  if (!tokens) return "—";
  if (tokens >= 1_000_000) return `${Math.round(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(tokens);
}

/** 一层价格(构成堆叠中的一行)。 */
function PriceLayer({
  label,
  prices,
  isRequestBilling,
  tone,
}: {
  label: string;
  prices: {
    inputPrice?: number;
    outputPrice?: number;
    cachePrice?: number;
    requestPrice?: number;
  };
  isRequestBilling: boolean;
  tone: "muted" | "normal" | "highlight";
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 border-l-2 py-1 pl-2.5",
        tone === "highlight"
          ? "border-brand"
          : tone === "normal"
            ? "border-foreground/25"
            : "border-border",
      )}
    >
      <span
        className={cn(
          "text-[11px]",
          tone === "highlight"
            ? "font-semibold text-foreground"
            : "text-muted-foreground",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "text-[11px] tabular-nums",
          tone === "highlight"
            ? "font-semibold text-brand"
            : tone === "normal"
              ? "text-foreground"
              : "text-muted-foreground",
        )}
      >
        {isRequestBilling ? (
          <>{formatPrice(prices.requestPrice)} / 请求</>
        ) : (
          <>
            入 {formatPrice(prices.inputPrice)} · 出{" "}
            {formatPrice(prices.outputPrice)}
            {prices.cachePrice ? <> · 缓存 {formatPrice(prices.cachePrice)}</> : null}
          </>
        )}
      </span>
    </div>
  );
}

/** 层间倍率连接行(×1.0 平台倍率 / ×0.7 我的倍率)。 */
function RateConnector({ label }: { label: string }) {
  return (
    <p className="py-0.5 pl-2.5 text-[10px] tabular-nums text-muted-foreground/70">
      {label}
    </p>
  );
}

/** 价格构成堆叠:厂商基准 × 平台倍率 = 平台单价 × 账号倍率 = 我的实价。 */
function PricingStack({
  pricing,
  isRequestBilling,
}: {
  pricing: ModelPricingBreakdown;
  isRequestBilling: boolean;
}) {
  const yours = pricing.yours;
  // 估算:每百万 输入+输出 各 1M 的实扣(按量计费才有意义)。
  const estimateSource = yours ?? pricing.platform;
  const estimate =
    !isRequestBilling &&
    typeof estimateSource.inputPrice === "number" &&
    typeof estimateSource.outputPrice === "number"
      ? estimateSource.inputPrice + estimateSource.outputPrice
      : null;

  return (
    <div className="mt-2 space-y-0 rounded-lg bg-secondary/50 p-2.5">
      {pricing.base ? (
        <>
          <PriceLayer
            label="厂商基准价"
            prices={pricing.base}
            isRequestBilling={false}
            tone="muted"
          />
          <RateConnector label={`× 平台倍率 ${pricing.platformMultiplier}`} />
        </>
      ) : null}
      <PriceLayer
        label="平台单价"
        prices={pricing.platform}
        isRequestBilling={isRequestBilling}
        tone={yours && pricing.accountRate !== null ? "normal" : "highlight"}
      />
      {yours && pricing.accountRate !== null ? (
        <>
          <RateConnector label={`× 我的账号倍率 ${pricing.accountRate}`} />
          <PriceLayer
            label="我的实价"
            prices={yours}
            isRequestBilling={isRequestBilling}
            tone="highlight"
          />
        </>
      ) : null}
      {!yours ? (
        <p className="pl-2.5 pt-1.5 text-[10px] text-muted-foreground">
          登录后显示你的实际价格
        </p>
      ) : null}
      {estimate !== null ? (
        <p className="pl-2.5 pt-1.5 text-[10px] tabular-nums text-muted-foreground">
          估算:每百万输入+输出 ≈ {yours ? "实扣" : "扣"} {formatPrice(estimate)}
        </p>
      ) : null}
    </div>
  );
}

export function ModelCard({ model }: { model: ModelCardData }) {
  const [copied, setCopied] = useState(false);
  const [showPricing, setShowPricing] = useState(false);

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
  // 登录用户的主价格 = 自己的实价;游客 = 平台单价。
  // 倍率数值与"平台价 vs 实价"对照仅管理员可见(accountRate 仅管理员非 null)。
  const yours = model.pricing?.yours ?? null;
  const accountRate = model.pricing?.accountRate ?? null;
  const showYours = yours !== null;
  const showRateInfo = accountRate !== null;
  const showContrast = showRateInfo && accountRate !== 1;
  // 普通用户实价与平台价不同(倍率≠1)时,展开层会暴露倍率机制 —— 不显示。
  const pricesDiffer =
    yours !== null &&
    model.pricing !== undefined &&
    (yours.inputPrice !== model.pricing.platform.inputPrice ||
      yours.outputPrice !== model.pricing.platform.outputPrice ||
      yours.requestPrice !== model.pricing.platform.requestPrice);
  const showPricingToggle =
    Boolean(model.pricing) && (showRateInfo || !pricesDiffer);

  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:border-border hover:shadow-md">
      {/* header: logo + name + price line */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="size-9 shrink-0">
            <AiBrandMark brandId={model.brandId} />
          </span>
          <div className="min-w-0">
            <p className="text-[15px] font-semibold leading-snug text-foreground">
              {model.label}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {isRequestBilling ? (
                <>
                  <span className="font-medium text-foreground">
                    {formatPrice(
                      showYours ? yours?.requestPrice : model.requestPrice,
                    )}{" "}
                    / 请求
                  </span>
                  {showContrast ? (
                    <span className="ml-1.5 text-muted-foreground/70 line-through">
                      {formatPrice(model.requestPrice)}
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  <span>输入 </span>
                  <span className="font-medium text-foreground">
                    {formatPrice(
                      showYours ? yours?.inputPrice : model.inputPrice,
                    )}
                  </span>
                  <span>　输出 </span>
                  <span className="font-medium text-foreground">
                    {formatPrice(
                      showYours ? yours?.outputPrice : model.outputPrice,
                    )}
                  </span>
                  {model.cacheEnabled !== false &&
                  (showYours ? yours?.cachePrice : model.cachePrice) ? (
                    <>
                      <span>　缓存 </span>
                      <span className="font-medium text-foreground">
                        {formatPrice(
                          showYours ? yours?.cachePrice : model.cachePrice,
                        )}
                      </span>
                    </>
                  ) : null}
                  {showContrast ? (
                    <span className="ml-1.5 tabular-nums text-muted-foreground/70">
                      (平台{" "}
                      <span className="line-through">
                        {formatPrice(model.inputPrice)}/{formatPrice(model.outputPrice)}
                      </span>
                      )
                    </span>
                  ) : null}
                </>
              )}
            </p>
            {showRateInfo ? (
              <p className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
                {showContrast ? (
                  <>
                    我的倍率{" "}
                    <span className="font-medium text-brand">
                      ×{accountRate}
                    </span>
                    ,以上为你的实付单价
                  </>
                ) : (
                  <>我的倍率 ×{accountRate}(标准价)</>
                )}
              </p>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          onClick={copyModelId}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
          title={`复制模型 ID：${model.id}`}
        >
          {copied ? (
            <>
              <Check className="size-3.5 text-emerald-600" />
              已复制
            </>
          ) : (
            <>
              <Copy className="size-3.5" />
              复制 ID
            </>
          )}
        </button>
      </div>

      {/* description */}
      <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-sm leading-6 text-muted-foreground">
        {model.description?.trim() || "暂无描述。"}
      </p>

      {/* 价格构成(倍率叠加透明化;普通用户实价≠平台价时不显示,避免暴露倍率) */}
      {model.pricing && showPricingToggle ? (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowPricing((prev) => !prev)}
            className="flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            aria-expanded={showPricing}
          >
            <ChevronDown
              className={cn(
                "size-3 transition-transform",
                showPricing && "rotate-180",
              )}
            />
            价格构成
            {showContrast ? (
              <span className="ml-1 rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-brand">
                我的 {accountRate}× 实价
              </span>
            ) : null}
          </button>
          {showPricing ? (
            <PricingStack
              pricing={model.pricing}
              isRequestBilling={isRequestBilling}
            />
          ) : null}
        </div>
      ) : null}

      {/* footer meta row */}
      <div className="mt-4 flex items-end justify-between gap-3 border-t border-border pt-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs">
            <span className="font-medium text-muted-foreground">default</span>
            <span
              className={cn(
                "font-medium",
                isRequestBilling ? "text-fuchsia-600" : "text-sky-600",
              )}
            >
              {isRequestBilling ? "按次计费" : "按量计费"}
            </span>
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {model.provider}　{formatContext(model.contextWindow)}
          </p>
        </div>

        <div className="flex shrink-0 items-end gap-4 text-center">
          <div>
            <p className="text-[10px] text-muted-foreground">延迟</p>
            <p className="text-xs font-medium text-foreground">
              {model.health.latencyMs != null
                ? `${model.health.latencyMs}ms`
                : "—"}
            </p>
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground">吞吐</p>
            <p className="text-xs font-medium text-foreground">
              {model.health.throughputTps != null
                ? `${model.health.throughputTps}t/s`
                : "—"}
            </p>
          </div>
          <div className="group relative flex cursor-default flex-col items-center">
            <p className="text-[10px] text-muted-foreground">状态</p>
            <ModelStatusBars status={model.health.status} className="mt-1" />

            {/* Hover tooltip: request counts by time window */}
            <div className="pointer-events-none absolute bottom-full right-0 z-20 mb-2 hidden w-40 rounded-lg border border-border bg-card p-3 text-left shadow-lg group-hover:block">
              <p className="mb-1.5 text-[11px] font-semibold text-foreground">
                请求次数
              </p>
              <div className="space-y-1 text-[11px] text-muted-foreground">
                <div className="flex items-center justify-between gap-3">
                  <span>近 1 小时</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {model.callStats?.lastHour ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span>近 24 小时</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {model.callStats?.last24h ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span>近 7 天</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {model.callStats?.last7d ?? 0}
                  </span>
                </div>
              </div>
              {/* little arrow */}
              <span className="absolute -bottom-1 right-4 size-2 rotate-45 border-b border-r border-border bg-card" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
