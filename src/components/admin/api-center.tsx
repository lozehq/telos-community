"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Activity,
  ArrowRight,
  Coins,
  Copy,
  Cpu,
  Download,
  FlaskConical,
  GitCompare,
  Loader2,
  Play,
  Save,
  Search,
  TrendingDown,
  TrendingUp,
  Upload,
  UserCog,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { TrendChart, BreakdownBars } from "@/components/ui/chart";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { ModelStatusBars } from "@/components/models/model-status-bars";
import { StatCard } from "@/components/admin/stat-card";
import type { ModelConfig } from "@/data/api-models";
import {
  PRICE_PRESETS,
  basePriceFor,
  type PricePresetId,
} from "@/data/api-models";
import type {
  AdminApiOverview,
  ApiUsageAudit,
  BusinessOverview,
} from "@/lib/admin";
import type { UsageTimeseriesPoint, CostBreakdownItem } from "@/lib/quota-store";
import { formatCredits, formatPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { BucketTag } from "@/components/admin/bucket-tag";

/** 耗时同时展示毫秒与秒:毫秒精确、秒数一眼可读,如 "53,112ms(53.1s)"。 */
function formatMs(ms: number): string {
  return `${formatNumber(ms)}ms（${(ms / 1000).toFixed(1)}s）`;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function formatTime(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
}

/** 环比:今日 vs 昨日,返回 {pct, up} 或 null(昨日为 0 无法比较)。 */
function deltaOf(
  today: number,
  yesterday: number,
): { pct: number; up: boolean } | null {
  if (yesterday <= 0) return null;
  const pct = ((today - yesterday) / yesterday) * 100;
  return { pct: Math.abs(pct), up: pct >= 0 };
}

/** 状态码归类的中文标签与配色(与后端 statusClassOf 对齐)。 */
const STATUS_META: Record<string, { label: string; color: string }> = {
  ok: { label: "成功 2xx", color: "#10b981" },
  auth: { label: "鉴权 401/403", color: "#f59e0b" },
  quota: { label: "限额 402/429", color: "#8b5cf6" },
  upstream: { label: "上游 5xx", color: "#ef4444" },
  other: { label: "其它", color: "#94a3b8" },
};

/** 单模型毛利率(%):(1 - 上游基准成本 / 平台售价) × 100;按次计费或无售价返回 null。 */
function marginOf(model: ModelConfig): number | null {
  if (model.billing !== "token") return null;
  const base = basePriceFor(model.id);
  const baseIn = model.baseInputPrice ?? base.inputPrice;
  const baseOut = model.baseOutputPrice ?? base.outputPrice;
  const saleIn = model.inputPrice ?? 0;
  const saleOut = model.outputPrice ?? 0;
  const saleSum = saleIn + saleOut;
  if (saleSum <= 0) return null;
  return (1 - (baseIn + baseOut) / saleSum) * 100;
}

/** 厂商分组:Anthropic / OpenAI / 国产 / 开源精选(用于定价矩阵筛选)。 */
const BRAND_GROUPS = [
  { id: "all", label: "全部" },
  { id: "anthropic", label: "Anthropic" },
  { id: "openai", label: "OpenAI" },
  { id: "cn", label: "国产大模型" },
  { id: "oss", label: "开源精选" },
] as const;

type BrandGroupId = (typeof BRAND_GROUPS)[number]["id"];

function brandGroupOf(model: ModelConfig): Exclude<BrandGroupId, "all"> {
  const hay = `${model.brandId} ${model.provider} ${model.id}`.toLowerCase();
  if (/anthropic|claude/.test(hay)) return "anthropic";
  if (/openai|gpt|o1|o3|o4/.test(hay)) return "openai";
  if (/moonshot|kimi|zhipu|glm|z\.ai|deepseek|qwen|alibaba|baidu|ernie|doubao|minimax|hunyuan|yi-|01-ai|stepfun/.test(hay))
    return "cn";
  return "oss";
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** 定价可编辑字段的指纹(用于「未保存」高亮与保存 Diff)。 */
function pricingSnapshot(m: ModelConfig): string {
  return JSON.stringify([
    m.inputPrice ?? null,
    m.outputPrice ?? null,
    m.cachePrice ?? null,
    m.requestPrice ?? null,
    m.billing,
    m.enabled,
    m.cacheEnabled !== false,
    (m.aliases ?? []).join("|"),
  ]);
}

/** 两个模型配置的字段差异(中文,给保存前确认弹窗)。 */
function pricingDiffLines(orig: ModelConfig | undefined, curr: ModelConfig): string[] {
  if (!orig) return ["新增模型"];
  const lines: string[] = [];
  const priceField = (
    label: string,
    a: number | undefined,
    b: number | undefined,
  ) => {
    if ((a ?? 0) !== (b ?? 0)) lines.push(`${label}:${formatPrice(a)} → ${formatPrice(b)}`);
  };
  priceField("输入价", orig.inputPrice, curr.inputPrice);
  priceField("输出价", orig.outputPrice, curr.outputPrice);
  priceField("缓存价", orig.cachePrice, curr.cachePrice);
  priceField("按次价", orig.requestPrice, curr.requestPrice);
  if (orig.billing !== curr.billing)
    lines.push(`计费:${orig.billing === "token" ? "按量" : "按次"} → ${curr.billing === "token" ? "按量" : "按次"}`);
  if (orig.enabled !== curr.enabled)
    lines.push(curr.enabled ? "启用" : "停用");
  if ((orig.cacheEnabled !== false) !== (curr.cacheEnabled !== false))
    lines.push(curr.cacheEnabled === false ? "关闭缓存省钱" : "开启缓存省钱");
  const origAlias = (orig.aliases ?? []).join(", ");
  const currAlias = (curr.aliases ?? []).join(", ");
  if (origAlias !== currAlias)
    lines.push(`别名:「${origAlias || "无"}」 → 「${currAlias || "无"}」`);
  return lines.length > 0 ? lines : ["(无实际变化)"];
}

function downloadTextFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function numOr(value: unknown, fallback: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** 按用户成本条目:id 保留 userId(用于跳转账号中心),name 为显示名。 */
export type CostByUserItem = CostBreakdownItem & { name: string };

export type ApiCenterProps = {
  overview: AdminApiOverview;
  defaultQuota: number;
  audit: ApiUsageAudit;
  usageTimeseries: UsageTimeseriesPoint[];
  usageTimeseries30: UsageTimeseriesPoint[];
  costByModel: CostBreakdownItem[];
  costByUser: CostByUserItem[];
  business: BusinessOverview;
};

/**
 * Unified API center: overview stats + charts, model pricing, upstream config,
 * and usage audit in one tabbed page. Per-account management (quota/plan/rate)
 * lives in the accounts center (/admin/accounts) — not duplicated here.
 */
export function ApiCenter({
  overview,
  defaultQuota,
  audit,
  usageTimeseries,
  usageTimeseries30,
  costByModel,
  costByUser,
  business,
}: ApiCenterProps) {
  const [playgroundOpen, setPlaygroundOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            API 中心
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            经营大盘、模型定价、上游同步与调用审计集中管理。
          </p>
        </div>
        <Button variant="outline" onClick={() => setPlaygroundOpen(true)}>
          <FlaskConical />
          在线调试
        </Button>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">经营大盘</TabsTrigger>
          <TabsTrigger value="pricing">模型与定价</TabsTrigger>
          <TabsTrigger value="upstream">上游与同步</TabsTrigger>
          <TabsTrigger value="audit">调用审计</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <OverviewTab
            audit={audit}
            usageTimeseries={usageTimeseries}
            usageTimeseries30={usageTimeseries30}
            costByModel={costByModel}
            costByUser={costByUser}
            business={business}
          />
        </TabsContent>

        <TabsContent value="pricing">
          <PricingTab overview={overview} defaultQuota={defaultQuota} />
        </TabsContent>

        <TabsContent value="upstream">
          <UpstreamTab overview={overview} defaultQuota={defaultQuota} />
        </TabsContent>

        <TabsContent value="audit">
          <AuditTab audit={audit} />
        </TabsContent>
      </Tabs>

      <PlaygroundDrawer
        open={playgroundOpen}
        onOpenChange={setPlaygroundOpen}
        models={overview.models}
      />

      {/* 账号套餐管理已并入账号中心 */}
      <Link href="/admin/accounts" className="group block">
        <Card className="transition-shadow hover:shadow-md">
          <CardContent className="flex items-center gap-3 px-4 py-3">
            <UserCog className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                账号套餐与额度管理已移至「账号中心」
              </p>
              <p className="text-[11px] text-muted-foreground">
                分配套餐(含有效期)、设额度、调倍率、封号 —— 全部在账号中心按账号操作
              </p>
            </div>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
          </CardContent>
        </Card>
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 概览 Tab                                                            */
/* ------------------------------------------------------------------ */

function DeltaText({
  delta,
}: {
  delta: { pct: number; up: boolean } | null;
}) {
  if (!delta) return <>较昨日 —</>;
  const Icon = delta.up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5",
        delta.up ? "text-emerald-600" : "text-red-600",
      )}
    >
      <Icon className="size-3" />
      {delta.pct.toFixed(1)}% 较昨日
    </span>
  );
}

function OverviewTab({
  audit,
  usageTimeseries,
  usageTimeseries30,
  costByModel,
  costByUser,
  business,
}: {
  audit: ApiUsageAudit;
  usageTimeseries: UsageTimeseriesPoint[];
  usageTimeseries30: UsageTimeseriesPoint[];
  costByModel: CostBreakdownItem[];
  costByUser: CostByUserItem[];
  business: BusinessOverview;
}) {
  const [range, setRange] = useState<"7" | "30">("7");
  const trendData = range === "7" ? usageTimeseries : usageTimeseries30;

  const { today, yesterday, todaySplit, margin, cacheSavingsToday } = business;
  const callsDelta = deltaOf(today.calls, yesterday.calls);
  const tokensDelta = deltaOf(today.tokens, yesterday.tokens);
  const costDelta = deltaOf(today.cost, yesterday.cost);

  const statusEntries = Object.entries(today.status)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const statusTotal = statusEntries.reduce((sum, [, v]) => sum + v, 0);
  const okRate =
    statusTotal > 0
      ? (((today.status.ok ?? 0) / statusTotal) * 100).toFixed(1)
      : null;

  const splitTotal =
    todaySplit.inputTokens + todaySplit.outputTokens + todaySplit.cachedTokens;
  const splitParts: Array<{ label: string; value: number; color: string }> = [
    { label: "输入", value: todaySplit.inputTokens, color: "#8b5cf6" },
    { label: "输出", value: todaySplit.outputTokens, color: "#0ea5e9" },
    { label: "缓存命中", value: todaySplit.cachedTokens, color: "#10b981" },
  ];

  const modelBars = costByModel.slice(0, 10).map((item) => ({
    name: item.id,
    value: item.cost,
  }));
  const topUsers = costByUser.filter((item) => item.cost > 0).slice(0, 10);
  const maxUserCost = topUsers[0]?.cost ?? 0;

  return (
    <div className="space-y-6">
      {/* 今日经营 KPI(含昨日环比) */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="今日调用"
          value={formatNumber(today.calls)}
          sub={<DeltaText delta={callsDelta} />}
          icon={Activity}
          accent="violet"
        />
        <StatCard
          label="今日 Token"
          value={formatNumber(today.tokens)}
          sub={<DeltaText delta={tokensDelta} />}
          icon={Cpu}
          accent="sky"
        />
        <StatCard
          label="今日扣费(额度)"
          value={formatCredits(today.cost)}
          sub={<DeltaText delta={costDelta} />}
          icon={Coins}
          accent="amber"
        />
        <StatCard
          label="今日毛利率"
          value={margin ? `${margin.marginPct.toFixed(1)}%` : "—"}
          sub={
            margin ? (
              <span
                className={cn(
                  margin.marginPct >= 50
                    ? "text-emerald-600"
                    : margin.marginPct >= 10
                      ? "text-amber-600"
                      : "text-red-600",
                )}
              >
                扣费 {formatCredits(margin.charged)} · 成本 ≈$
                {margin.upstreamCost.toFixed(2)}
              </span>
            ) : (
              "今日暂无消耗"
            )
          }
          icon={TrendingUp}
          accent="emerald"
        />
      </div>

      {/* Token 拆解 · 缓存节省 · 质量(状态码分布) */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>今日 Token 构成</CardTitle>
            <CardDescription>输入 / 输出 / 缓存命中。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-secondary">
              {splitParts.map((part) =>
                splitTotal > 0 && part.value > 0 ? (
                  <span
                    key={part.label}
                    className="block h-full"
                    style={{
                      width: `${(part.value / splitTotal) * 100}%`,
                      backgroundColor: part.color,
                    }}
                  />
                ) : null,
              )}
            </div>
            <div className="space-y-1.5">
              {splitParts.map((part) => (
                <div
                  key={part.label}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: part.color }}
                    />
                    {part.label}
                  </span>
                  <span className="tabular-nums text-foreground">
                    {formatNumber(part.value)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>缓存节省(今日)</CardTitle>
            <CardDescription>命中缓存为平台省下的成本。</CardDescription>
          </CardHeader>
          <CardContent className="flex h-full flex-col justify-center">
            <p className="text-3xl font-semibold tracking-tight text-emerald-600 tabular-nums">
              ${cacheSavingsToday.toFixed(2)}
            </p>
            <p className="mt-2 text-[11px] text-muted-foreground">
              缓存命中 {formatNumber(todaySplit.cachedTokens)} tokens,按「输入价
              − 缓存价」差额估算。命中越多,毛利越高。
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              调用质量
              {okRate ? (
                <Badge
                  variant={
                    Number(okRate) >= 98
                      ? "success"
                      : Number(okRate) >= 90
                        ? "warning"
                        : "danger"
                  }
                  className="ml-2"
                >
                  成功率 {okRate}%
                </Badge>
              ) : null}
            </CardTitle>
            <CardDescription>今日状态码分布。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {statusTotal === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                今日暂无调用
              </p>
            ) : (
              <>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-secondary">
                  {statusEntries.map(([cls, value]) => (
                    <span
                      key={cls}
                      className="block h-full"
                      style={{
                        width: `${(value / statusTotal) * 100}%`,
                        backgroundColor:
                          STATUS_META[cls]?.color ?? STATUS_META.other.color,
                      }}
                    />
                  ))}
                </div>
                <div className="space-y-1.5">
                  {statusEntries.map(([cls, value]) => (
                    <div
                      key={cls}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <span
                          className="size-2.5 rounded-full"
                          style={{
                            backgroundColor:
                              STATUS_META[cls]?.color ??
                              STATUS_META.other.color,
                          }}
                        />
                        {STATUS_META[cls]?.label ?? cls}
                      </span>
                      <span className="tabular-nums text-foreground">
                        {formatNumber(value)}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 用量趋势(7/30 切换) */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>用量趋势</CardTitle>
            <CardDescription>
              全站 Token 与消耗额度按日分布(累计调用{" "}
              {formatNumber(audit.totals.calls)} 次 ·{" "}
              {formatNumber(audit.totals.totalTokens)} tokens ·{" "}
              {formatCredits(audit.totals.cost)} 额度)。
            </CardDescription>
          </div>
          <div className="flex gap-1">
            {(["7", "30"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                  range === r
                    ? "border-brand bg-brand/10 text-brand"
                    : "border-border text-muted-foreground hover:bg-accent",
                )}
              >
                近 {r} 日
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <TrendChart
            data={trendData}
            series={[
              { key: "tokens", label: "Token" },
              { key: "cost", label: "消耗" },
            ]}
            height={280}
            showLegend
            format="number"
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>按模型成本 Top 10</CardTitle>
            <CardDescription>近 7 日消耗最高的模型。</CardDescription>
          </CardHeader>
          <CardContent>
            <BreakdownBars data={modelBars} height={280} format="credits" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>按用户成本 Top 10</CardTitle>
            <CardDescription>
              近 7 日消耗最高的用户,点击直接进入账号中心管理。
            </CardDescription>
          </CardHeader>
          <CardContent>
            {topUsers.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                近 7 日暂无消耗
              </p>
            ) : (
              <div className="space-y-1.5">
                {topUsers.map((item, index) => (
                  <Link
                    key={item.id}
                    href={`/admin/accounts?focus=${item.id}`}
                    className="group flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors hover:bg-secondary/60"
                  >
                    <span className="w-4 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="w-40 shrink-0 truncate text-xs font-medium text-foreground group-hover:text-brand">
                      {item.name}
                    </span>
                    <span className="h-3.5 flex-1 overflow-hidden rounded-full bg-secondary">
                      <span
                        className="block h-full rounded-full bg-brand/70 transition-all group-hover:bg-brand"
                        style={{
                          width: `${maxUserCost > 0 ? Math.max(2, (item.cost / maxUserCost) * 100) : 0}%`,
                        }}
                      />
                    </span>
                    <span className="w-20 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                      {formatCredits(item.cost)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 模型与定价 Tab                                                      */
/* ------------------------------------------------------------------ */

function PricingTab({
  overview,
  defaultQuota,
}: {
  overview: AdminApiOverview;
  defaultQuota: number;
}) {
  const router = useRouter();

  const [models, setModels] = useState<ModelConfig[]>(
    overview.models.map((model) => ({
      id: model.id,
      label: model.label,
      brandId: model.brandId,
      provider: model.provider,
      contextWindow: model.contextWindow,
      enabled: model.enabled,
      billing: model.billing,
      inputPrice: model.inputPrice,
      outputPrice: model.outputPrice,
      cachePrice: model.cachePrice,
      baseInputPrice: model.baseInputPrice,
      baseOutputPrice: model.baseOutputPrice,
      baseCachePrice: model.baseCachePrice,
      requestPrice: model.requestPrice,
      description: model.description,
      aliases: model.aliases ?? [],
      cacheEnabled: model.cacheEnabled ?? true,
    })),
  );
  const [health, setHealth] = useState<
    Record<string, AdminApiOverview["models"][number]["health"]>
  >(() => Object.fromEntries(overview.models.map((m) => [m.id, m.health])));

  // 原始快照(用于「未保存」高亮 + 保存 Diff)。overview 变化后不自动重置,
  // 与既有 useState 初始化语义一致(保存后走 router.refresh 重挂载)。
  const originalSnapshotRef = useRef(
    new Map(overview.models.map((m) => [m.id, pricingSnapshot(m as ModelConfig)])),
  );
  const originalModelRef = useRef(
    new Map(overview.models.map((m) => [m.id, m as ModelConfig])),
  );

  const [savingConfig, setSavingConfig] = useState(false);
  const [priceMultiplier, setPriceMultiplier] = useState(
    overview.priceMultiplier,
  );
  const [applyingMultiplier, setApplyingMultiplier] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmMultiplier, setConfirmMultiplier] = useState(false);

  // 预置档位:选中的档位 + 选中的模型集合
  const [selectedPreset, setSelectedPreset] = useState<PricePresetId>("standard");
  const [selectedModelIds, setSelectedModelIds] = useState<Set<string>>(
    new Set(),
  );
  const [applyingPreset, setApplyingPreset] = useState(false);

  // 筛选 + 批量工具
  const [search, setSearch] = useState("");
  const [brandFilter, setBrandFilter] = useState<BrandGroupId>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "enabled" | "disabled"
  >("all");
  const [batchRate, setBatchRate] = useState("2");
  const [testingId, setTestingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const enabledCount = models.filter((model) => model.enabled).length;

  const dirtyIds = models
    .filter((m) => originalSnapshotRef.current.get(m.id) !== pricingSnapshot(m))
    .map((m) => m.id);
  const dirtySet = new Set(dirtyIds);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models.filter((m) => {
      if (brandFilter !== "all" && brandGroupOf(m) !== brandFilter) return false;
      if (statusFilter === "enabled" && !m.enabled) return false;
      if (statusFilter === "disabled" && m.enabled) return false;
      if (q) {
        const hay = `${m.label} ${m.id} ${(m.aliases ?? []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [models, search, brandFilter, statusFilter]);

  function toggleModelSelection(modelId: string) {
    setSelectedModelIds((prev) => {
      const next = new Set(prev);
      if (next.has(modelId)) next.delete(modelId);
      else next.add(modelId);
      return next;
    });
  }

  async function applyPreset() {
    if (selectedModelIds.size === 0) {
      toast.error("请先勾选要应用的模型");
      return;
    }
    setApplyingPreset(true);
    try {
      const response = await fetch("/api/admin/api-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applyPreset: {
            presetId: selectedPreset,
            modelIds: [...selectedModelIds],
          },
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        models?: ModelConfig[];
        error?: string;
      };
      if (response.ok) {
        if (Array.isArray(data.models)) {
          const next = data.models;
          setModels(next);
          originalSnapshotRef.current = new Map(
            next.map((m) => [m.id, pricingSnapshot(m)]),
          );
          originalModelRef.current = new Map(next.map((m) => [m.id, m]));
        }
        const preset = PRICE_PRESETS.find((p) => p.id === selectedPreset);
        toast.success(
          `已对 ${selectedModelIds.size} 个模型应用「${preset?.label}」`,
        );
        setSelectedModelIds(new Set());
        router.refresh();
      } else {
        toast.error(data.error ?? "应用档位失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setApplyingPreset(false);
    }
  }

  function updateModel(id: string, patch: Partial<ModelConfig>) {
    setModels((prev) =>
      prev.map((model) => (model.id === id ? { ...model, ...patch } : model)),
    );
  }

  function applyBatchRate() {
    const rate = Number(batchRate);
    if (!Number.isFinite(rate) || rate <= 0) {
      toast.error("倍率需为大于 0 的数字");
      return;
    }
    if (selectedModelIds.size === 0) {
      toast.error("请先勾选要调整的模型");
      return;
    }
    setModels((prev) =>
      prev.map((m) =>
        selectedModelIds.has(m.id) && m.billing === "token"
          ? {
              ...m,
              inputPrice: round4((m.inputPrice ?? 0) * rate),
              outputPrice: round4((m.outputPrice ?? 0) * rate),
              cachePrice:
                m.cachePrice != null ? round4(m.cachePrice * rate) : m.cachePrice,
            }
          : m,
      ),
    );
    toast.success(
      `已对 ${selectedModelIds.size} 个模型的售价 ×${rate}(未保存,记得点「保存改动」)`,
    );
  }

  function batchToggleEnabled(enabled: boolean) {
    if (selectedModelIds.size === 0) {
      toast.error("请先勾选模型");
      return;
    }
    setModels((prev) =>
      prev.map((m) => (selectedModelIds.has(m.id) ? { ...m, enabled } : m)),
    );
    toast.success(
      `已${enabled ? "启用" : "停用"} ${selectedModelIds.size} 个模型(未保存)`,
    );
  }

  async function testModel(modelId: string) {
    setTestingId(modelId);
    try {
      const response = await fetch("/api/admin/model-health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        health?: AdminApiOverview["models"][number]["health"];
        error?: string;
      };
      if (response.ok && data.health) {
        const nextHealth = data.health;
        setHealth((prev) => ({ ...prev, [modelId]: nextHealth }));
        const ms =
          nextHealth.latencyMs != null ? ` · ${nextHealth.latencyMs}ms` : "";
        toast.success(`${modelId}:${nextHealth.status}${ms}`);
      } else {
        toast.error(data.error ?? "测速失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setTestingId(null);
    }
  }

  function exportJson() {
    downloadTextFile(
      JSON.stringify(models, null, 2),
      "telos-model-pricing.json",
      "application/json",
    );
    toast.success("已导出价格表 JSON");
  }

  function exportCsv() {
    const header = [
      "id",
      "label",
      "provider",
      "billing",
      "inputPrice",
      "outputPrice",
      "cachePrice",
      "cacheEnabled",
      "requestPrice",
      "enabled",
      "aliases",
    ];
    const lines = [header.join(",")];
    for (const m of models) {
      lines.push(
        [
          m.id,
          csvCell(m.label),
          csvCell(m.provider ?? ""),
          m.billing,
          m.inputPrice ?? "",
          m.outputPrice ?? "",
          m.cachePrice ?? "",
          m.cacheEnabled === false ? "0" : "1",
          m.requestPrice ?? "",
          m.enabled ? "1" : "0",
          csvCell((m.aliases ?? []).join("|")),
        ].join(","),
      );
    }
    downloadTextFile(lines.join("\n"), "telos-model-pricing.csv", "text/csv");
    toast.success("已导出价格表 CSV");
  }

  async function importJson(file: File) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!Array.isArray(parsed)) {
        toast.error("JSON 需为模型数组");
        return;
      }
      const byId = new Map<string, Record<string, unknown>>(
        parsed
          .filter(
            (x): x is Record<string, unknown> =>
              !!x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string",
          )
          .map((x) => [String(x.id), x]),
      );
      let applied = 0;
      setModels((prev) =>
        prev.map((m) => {
          const patch = byId.get(m.id);
          if (!patch) return m;
          applied += 1;
          return {
            ...m,
            billing: patch.billing === "request" ? "request" : "token",
            inputPrice: numOr(patch.inputPrice, m.inputPrice),
            outputPrice: numOr(patch.outputPrice, m.outputPrice),
            cachePrice: numOr(patch.cachePrice, m.cachePrice),
            cacheEnabled:
              typeof patch.cacheEnabled === "boolean"
                ? patch.cacheEnabled
                : patch.cacheEnabled === "0"
                  ? false
                  : m.cacheEnabled,
            requestPrice: numOr(patch.requestPrice, m.requestPrice),
            enabled:
              typeof patch.enabled === "boolean" ? patch.enabled : m.enabled,
            aliases:
              typeof patch.aliases === "string"
                ? patch.aliases.split(/[|,]/).map((s) => s.trim()).filter(Boolean)
                : Array.isArray(patch.aliases)
                  ? patch.aliases.filter((s): s is string => typeof s === "string")
                  : m.aliases,
          };
        }),
      );
      toast.success(`已导入 ${applied} 个模型的定价(未保存,请核对后保存)`);
    } catch {
      toast.error("解析失败:不是合法 JSON");
    }
  }

  async function saveConfig() {
    setConfirmSave(false);
    setSavingConfig(true);
    try {
      const response = await fetch("/api/admin/api-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ models, defaultQuota }),
      });
      if (response.ok) {
        // 保存成功后把当前值设为新基线,清除「未保存」高亮
        // (router.refresh 不会重挂载客户端组件,故手动刷新快照)。
        originalSnapshotRef.current = new Map(
          models.map((m) => [m.id, pricingSnapshot(m)]),
        );
        originalModelRef.current = new Map(models.map((m) => [m.id, m]));
        toast.success("配置已保存");
        router.refresh();
      } else {
        toast.error("保存失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setSavingConfig(false);
    }
  }

  async function applyPriceMultiplier() {
    setConfirmMultiplier(false);
    setApplyingMultiplier(true);
    try {
      const response = await fetch("/api/admin/api-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceMultiplier }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        multiplier?: number;
        models?: ModelConfig[];
        error?: string;
      };
      if (response.ok) {
        if (Array.isArray(data.models)) {
          const next = data.models;
          setModels(next);
          originalSnapshotRef.current = new Map(
            next.map((m) => [m.id, pricingSnapshot(m)]),
          );
          originalModelRef.current = new Map(next.map((m) => [m.id, m]));
        }
        if (typeof data.multiplier === "number")
          setPriceMultiplier(data.multiplier);
        toast.success(`已按「真实价 × ${data.multiplier}」重算全部模型价格`);
        router.refresh();
      } else {
        toast.error(data.error ?? "设置倍率失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setApplyingMultiplier(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* 预置档位(定价解耦) */}
      <Card>
        <CardHeader>
          <CardTitle>预置档位</CardTitle>
          <CardDescription>
            每个模型的「最终单价」即实际计费价,可直接在下方表格逐个编辑。档位是批量设置工具:选中模型后一键套用,按「基准价 × 档位系数」重算,不会叠加。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-wrap gap-1.5">
              {PRICE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedPreset(preset.id)}
                  title={preset.description}
                  className={cn(
                    "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                    selectedPreset === preset.id
                      ? "border-brand bg-brand/10 text-brand"
                      : "border-border text-muted-foreground hover:bg-accent",
                  )}
                >
                  {preset.label} ×{preset.factor}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">
              已选 {selectedModelIds.size} 个模型
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setSelectedModelIds(
                  new Set(models.filter((m) => m.enabled).map((m) => m.id)),
                )
              }
            >
              全选启用
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedModelIds(new Set())}
            >
              清空
            </Button>
            <Button
              onClick={applyPreset}
              disabled={applyingPreset || selectedModelIds.size === 0}
            >
              {applyingPreset ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Save />
              )}
              应用档位到选中模型
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Multiplier */}
      <Card>
        <CardHeader>
          <CardTitle>消耗倍率(批量重算工具)</CardTitle>
          <CardDescription>
            可选的批量工具:按「基准价 × 倍率」重算全部模型最终价。与逐模型编辑、预置档位相互独立,最后保存/应用的值生效。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1.5">
              <span className="text-xs text-muted-foreground">当前倍率</span>
              <div className="flex items-center gap-1.5">
                <span className="text-sm text-muted-foreground">×</span>
                <Input
                  type="number"
                  step="0.5"
                  min="0.1"
                  value={priceMultiplier}
                  onChange={(event) =>
                    setPriceMultiplier(Number(event.target.value))
                  }
                  className="w-28"
                />
              </div>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[1, 3, 5, 10].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPriceMultiplier(preset)}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    priceMultiplier === preset
                      ? "border-violet-500 bg-violet-50 text-violet-700"
                      : "border-border text-muted-foreground hover:bg-accent",
                  )}
                >
                  ×{preset}
                </button>
              ))}
            </div>
            <Button
              onClick={() => setConfirmMultiplier(true)}
              disabled={applyingMultiplier || !(priceMultiplier > 0)}
            >
              {applyingMultiplier ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Save />
              )}
              一键应用倍率
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 定价矩阵:筛选 + 批量 + 导入导出 + 毛利率 + 别名 + 测速 + 保存 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            模型价格
            <Badge variant="secondary">
              {enabledCount}/{models.length} 启用
            </Badge>
            {dirtyIds.length > 0 ? (
              <Badge variant="warning">{dirtyIds.length} 项未保存</Badge>
            ) : null}
          </CardTitle>
          <CardDescription>
            「最终单价」即实际计费价,直接编辑即可。毛利率 =(1 − 上游基准成本 /
            平台售价)。缓存列的「省钱开/关」控制该模型命中缓存的 token 是否享受折扣
            (关闭=按输入价全额计费并剥离缓存标记)。改动暂存本页,点「保存改动」后
            对所有用户生效。价格单位:USD / 1M tokens。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* 工具栏:搜索 / 厂商 / 状态 / 导入导出 */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索模型 / ID / 别名"
                className="h-8 w-52 pl-7"
                aria-label="搜索模型"
              />
            </div>
            <div className="w-32">
              <Select
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value as BrandGroupId)}
                className="h-8"
                aria-label="厂商筛选"
              >
                {BRAND_GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-24">
              <Select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as "all" | "enabled" | "disabled",
                  )
                }
                className="h-8"
                aria-label="启用状态筛选"
              >
                <option value="all">全部</option>
                <option value="enabled">已启用</option>
                <option value="disabled">已停用</option>
              </Select>
            </div>
            <span className="text-[11px] text-muted-foreground">
              显示 {filteredModels.length} / {models.length}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void importJson(file);
                  e.target.value = "";
                }}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload />
                导入
              </Button>
              <Button variant="outline" size="sm" onClick={exportJson}>
                <Download />
                JSON
              </Button>
              <Button variant="outline" size="sm" onClick={exportCsv}>
                <Download />
                CSV
              </Button>
            </div>
          </div>

          {/* 批量工具条:勾选后出现 */}
          {selectedModelIds.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-brand/30 bg-brand/5 px-3 py-2">
              <span className="text-xs font-medium text-brand">
                已选 {selectedModelIds.size} 个
              </span>
              <span className="text-[11px] text-muted-foreground">售价 ×</span>
              <Input
                type="number"
                step="0.5"
                min="0.1"
                value={batchRate}
                onChange={(e) => setBatchRate(e.target.value)}
                className="h-7 w-20"
                aria-label="批量倍率"
              />
              <Button variant="outline" size="sm" onClick={applyBatchRate}>
                批量调价
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => batchToggleEnabled(true)}
              >
                批量启用
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => batchToggleEnabled(false)}
              >
                批量停用
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedModelIds(new Set())}
              >
                取消选择
              </Button>
            </div>
          ) : null}
        </CardContent>
        <CardContent className="px-0 py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    aria-label="全选当前筛选模型"
                    checked={
                      filteredModels.length > 0 &&
                      filteredModels.every((m) => selectedModelIds.has(m.id))
                    }
                    onChange={(event) => {
                      setSelectedModelIds((prev) => {
                        const next = new Set(prev);
                        if (event.target.checked)
                          filteredModels.forEach((m) => next.add(m.id));
                        else filteredModels.forEach((m) => next.delete(m.id));
                        return next;
                      });
                    }}
                    className="size-4 accent-brand"
                  />
                </TableHead>
                <TableHead>模型</TableHead>
                <TableHead>计费</TableHead>
                <TableHead>输入</TableHead>
                <TableHead>输出</TableHead>
                <TableHead>缓存</TableHead>
                <TableHead>按次价</TableHead>
                <TableHead>毛利率</TableHead>
                <TableHead>状态 / 测速</TableHead>
                <TableHead>启用</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredModels.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={10}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    没有匹配的模型
                  </TableCell>
                </TableRow>
              ) : (
                filteredModels.map((model) => {
                  const margin = marginOf(model);
                  const dirty = dirtySet.has(model.id);
                  return (
                    <TableRow
                      key={model.id}
                      className={cn(dirty && "bg-amber-50/60")}
                    >
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`选择 ${model.label}`}
                          checked={selectedModelIds.has(model.id)}
                          onChange={() => toggleModelSelection(model.id)}
                          className="size-4 accent-brand"
                        />
                      </TableCell>
                      <TableCell>
                        <p className="flex items-center gap-1.5 font-medium text-foreground">
                          {model.label}
                          {dirty ? (
                            <span
                              className="size-1.5 rounded-full bg-amber-500"
                              title="有未保存改动"
                            />
                          ) : null}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {model.id}
                        </p>
                        <input
                          value={(model.aliases ?? []).join(", ")}
                          onChange={(e) =>
                            updateModel(model.id, {
                              aliases: e.target.value
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="别名(逗号分隔,可指向此模型)"
                          className="mt-1 w-52 rounded border border-input bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          aria-label={`${model.label} 别名`}
                        />
                      </TableCell>
                      <TableCell>
                        <div className="w-20">
                          <Select
                            value={model.billing}
                            onChange={(event) =>
                              updateModel(model.id, {
                                billing: event.target.value as
                                  | "token"
                                  | "request",
                              })
                            }
                            className="h-8"
                            aria-label={`${model.label} 计费方式`}
                          >
                            <option value="token">按量</option>
                            <option value="request">按次</option>
                          </Select>
                        </div>
                      </TableCell>
                      <TableCell>
                        <PriceInput
                          label={`${model.label} 输入价`}
                          value={model.inputPrice}
                          onChange={(value) =>
                            updateModel(model.id, { inputPrice: value })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <PriceInput
                          label={`${model.label} 输出价`}
                          value={model.outputPrice}
                          onChange={(value) =>
                            updateModel(model.id, { outputPrice: value })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {model.cacheEnabled === false ? (
                            <span className="w-20 rounded-md border border-dashed border-border px-2 py-1 text-center text-[10px] text-muted-foreground">
                              已关闭
                            </span>
                          ) : (
                            <PriceInput
                              label={`${model.label} 缓存价`}
                              value={model.cachePrice}
                              onChange={(value) =>
                                updateModel(model.id, { cachePrice: value })
                              }
                            />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              updateModel(model.id, {
                                cacheEnabled:
                                  model.cacheEnabled === false ? true : false,
                              })
                            }
                            title={
                              model.cacheEnabled === false
                                ? "开启缓存省钱:命中缓存的 token 按缓存价折扣计费"
                                : "关闭缓存省钱:命中缓存的 token 按输入价全额计费,且转发时剥离缓存标记"
                            }
                            className={cn(
                              "shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-medium transition-colors",
                              model.cacheEnabled === false
                                ? "border-border text-muted-foreground hover:bg-accent"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
                            )}
                          >
                            {model.cacheEnabled === false ? "省钱关" : "省钱开"}
                          </button>
                        </div>
                      </TableCell>
                      <TableCell>
                        <PriceInput
                          label={`${model.label} 按次价`}
                          value={model.requestPrice}
                          onChange={(value) =>
                            updateModel(model.id, { requestPrice: value })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        {margin === null ? (
                          <span className="text-[11px] text-muted-foreground">
                            —
                          </span>
                        ) : (
                          <Badge
                            variant={
                              margin >= 50
                                ? "success"
                                : margin >= 10
                                  ? "warning"
                                  : "danger"
                            }
                          >
                            {margin.toFixed(0)}%
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <ModelStatusBars
                            status={health[model.id]?.status ?? "unknown"}
                          />
                          <span className="w-12 text-[11px] tabular-nums text-muted-foreground">
                            {health[model.id]?.latencyMs != null
                              ? `${health[model.id]?.latencyMs}ms`
                              : "—"}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-6"
                            onClick={() => testModel(model.id)}
                            disabled={testingId === model.id}
                            title="实时测速"
                          >
                            {testingId === model.id ? (
                              <Loader2 className="animate-spin" />
                            ) : (
                              <Zap />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>
                        <input
                          type="checkbox"
                          checked={model.enabled}
                          onChange={(event) =>
                            updateModel(model.id, {
                              enabled: event.target.checked,
                            })
                          }
                          className="size-4 accent-violet-600"
                          aria-label={`${model.label} 启用`}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
        <CardFooter className="justify-between">
          <span className="text-[11px] text-muted-foreground">
            {dirtyIds.length > 0
              ? `${dirtyIds.length} 项改动待保存`
              : "无未保存改动"}
          </span>
          <Button
            onClick={() => setConfirmSave(true)}
            disabled={savingConfig || dirtyIds.length === 0}
          >
            {savingConfig ? <Loader2 className="animate-spin" /> : <Save />}
            保存改动
          </Button>
        </CardFooter>
      </Card>

      <ConfirmDialog
        open={confirmSave}
        onOpenChange={setConfirmSave}
        title={`保存 ${dirtyIds.length} 项改动？`}
        description={
          <div className="max-h-64 space-y-2 overflow-y-auto text-left">
            {dirtyIds.length === 0 ? (
              <span>没有改动。</span>
            ) : (
              dirtyIds.map((id) => {
                const curr = models.find((m) => m.id === id);
                if (!curr) return null;
                return (
                  <div
                    key={id}
                    className="rounded-md border border-border p-2"
                  >
                    <p className="font-mono text-[11px] text-foreground">
                      {curr.id}
                    </p>
                    <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                      {pricingDiffLines(
                        originalModelRef.current.get(id),
                        curr,
                      ).map((line, i) => (
                        <li key={i}>· {line}</li>
                      ))}
                    </ul>
                  </div>
                );
              })
            )}
          </div>
        }
        confirmText="确认保存"
        loading={savingConfig}
        onConfirm={saveConfig}
      />
      <ConfirmDialog
        open={confirmMultiplier}
        onOpenChange={setConfirmMultiplier}
        title={`应用 ×${priceMultiplier} 倍率？`}
        description="将按「真实厂商价 × 倍率」重算全部模型价格并立即生效，影响所有用户的额度消耗速度。"
        confirmText="确认应用"
        destructive
        loading={applyingMultiplier}
        onConfirm={applyPriceMultiplier}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 上游与同步 Tab                                                      */
/* ------------------------------------------------------------------ */

type SyncDiff = {
  added: string[];
  removed: string[];
  total: number;
};

function UpstreamTab({
  overview,
  defaultQuota,
}: {
  overview: AdminApiOverview;
  defaultQuota: number;
}) {
  const router = useRouter();

  const [baseUrl, setBaseUrl] = useState(overview.upstreamBaseUrl);
  const [apiKey, setApiKey] = useState("");
  const [defaultQuotaCredits, setDefaultQuotaCredits] = useState(defaultQuota);

  const [savingConfig, setSavingConfig] = useState(false);
  const [checking, setChecking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);

  // 同步预览:先 dryRun 取 Diff,确认后再落库。
  const [syncDiff, setSyncDiff] = useState<SyncDiff | null>(null);
  const [applyingSync, setApplyingSync] = useState(false);

  async function saveConfig() {
    setConfirmSave(false);
    setSavingConfig(true);
    try {
      const payload: {
        defaultQuota: number;
        upstream?: { baseUrl: string; apiKey: string };
      } = { defaultQuota: defaultQuotaCredits };
      if (baseUrl || apiKey) {
        payload.upstream = { baseUrl, apiKey };
      }
      const response = await fetch("/api/admin/api-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.ok) {
        toast.success("配置已保存");
        setApiKey("");
        router.refresh();
      } else {
        toast.error("保存失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setSavingConfig(false);
    }
  }

  async function runHealthCheck() {
    setChecking(true);
    try {
      const response = await fetch("/api/admin/model-health", {
        method: "POST",
      });
      if (response.ok) {
        toast.success("模型检测完成");
        router.refresh();
      } else {
        toast.error("检测失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setChecking(false);
    }
  }

  async function previewSync() {
    setSyncing(true);
    try {
      const response = await fetch("/api/admin/api-config?dryRun=1", {
        method: "PUT",
      });
      const data = (await response.json().catch(() => ({}))) as {
        added?: string[];
        removed?: string[];
        total?: number;
        error?: string;
      };
      if (response.ok) {
        setSyncDiff({
          added: data.added ?? [],
          removed: data.removed ?? [],
          total: data.total ?? 0,
        });
      } else {
        toast.error(data.error ?? "获取同步预览失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setSyncing(false);
    }
  }

  async function applySync() {
    setApplyingSync(true);
    try {
      const response = await fetch("/api/admin/api-config", { method: "PUT" });
      const data = (await response.json().catch(() => ({}))) as {
        added?: string[];
        removed?: string[];
        total?: number;
        error?: string;
      };
      if (response.ok) {
        const added = data.added?.length ?? 0;
        const removed = data.removed?.length ?? 0;
        if (added || removed) {
          toast.success(
            `已与上游对齐：新增 ${added} · 移除 ${removed}，现共 ${data.total} 个`,
          );
        } else {
          toast.success(`已是最新：与上游一致，共 ${data.total} 个模型`);
        }
        setSyncDiff(null);
        router.refresh();
      } else {
        toast.error(data.error ?? "同步失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setApplyingSync(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-foreground">
            上游配置
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            上游状态：
            <Badge
              variant={overview.upstreamConfigured ? "success" : "danger"}
              className="ml-1"
            >
              {overview.upstreamConfigured ? "已配置" : "未配置"}
            </Badge>
            <span className="ml-2 text-muted-foreground">
              今日 {overview.dailyTokens} tokens ·{" "}
              {formatCredits(overview.dailyCost)} 额度
            </span>
          </p>
        </div>
      </div>

      {/* Upstream config */}
      <Card>
        <CardHeader>
          <CardTitle>上游配置</CardTitle>
          <CardDescription>
            OpenAI / Anthropic 兼容中转地址与密钥；默认额度用于新注册用户。
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-xs text-muted-foreground">上游 Base URL</span>
            <Input
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="http://220.160.33.23:3456"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs text-muted-foreground">
              上游 API Key（留空表示不修改）
            </span>
            <Input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="r2api-..."
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs text-muted-foreground">
              默认额度（新用户）
            </span>
            <Input
              type="number"
              step="0.5"
              value={defaultQuotaCredits}
              onChange={(event) =>
                setDefaultQuotaCredits(Number(event.target.value))
              }
            />
          </label>
        </CardContent>
        <CardFooter className="flex-wrap">
          <Button onClick={() => setConfirmSave(true)} disabled={savingConfig}>
            {savingConfig ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Save />
            )}
            保存配置
          </Button>
          <Button
            variant="outline"
            onClick={runHealthCheck}
            disabled={checking}
          >
            {checking ? <Loader2 className="animate-spin" /> : <Activity />}
            全部检测
          </Button>
          <Button
            variant="outline"
            onClick={previewSync}
            disabled={syncing}
          >
            {syncing ? (
              <Loader2 className="animate-spin" />
            ) : (
              <GitCompare />
            )}
            预览同步差异
          </Button>
        </CardFooter>
      </Card>

      {/* 逐账号额度设置已收编进账号中心(/admin/accounts),此处不再重复。 */}
      <Link href="/admin/accounts" className="group block">
        <Card className="transition-shadow hover:shadow-md">
          <CardContent className="flex items-center gap-3 px-4 py-3">
            <UserCog className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                逐个设置用户额度 / 套餐 / 倍率?
              </p>
              <p className="text-[11px] text-muted-foreground">
                前往「账号中心」按账号操作,支持搜索与有效期管理
              </p>
            </div>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
          </CardContent>
        </Card>
      </Link>

      <ConfirmDialog
        open={confirmSave}
        onOpenChange={setConfirmSave}
        title="保存配置？"
        description="将覆盖上游地址/密钥与默认额度。此操作立即对所有用户生效。"
        confirmText="确认保存"
        loading={savingConfig}
        onConfirm={saveConfig}
      />

      {/* 同步差异预览:dryRun 结果 -> 确认后落库 */}
      <ConfirmDialog
        open={syncDiff !== null}
        onOpenChange={(open) => {
          if (!open) setSyncDiff(null);
        }}
        title="同步上游模型目录"
        description={
          syncDiff ? (
            syncDiff.added.length === 0 && syncDiff.removed.length === 0 ? (
              <span>
                本地目录已与上游一致(共 {syncDiff.total} 个模型),无需同步。
              </span>
            ) : (
              <div className="max-h-64 space-y-3 overflow-y-auto text-left">
                <p>
                  同步后本地共 <strong>{syncDiff.total}</strong> 个模型。已启用
                  模型的价格与别名会保留,仅目录本身对齐上游。
                </p>
                {syncDiff.added.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-emerald-600">
                      新增 {syncDiff.added.length} 个
                    </p>
                    <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-muted-foreground">
                      {syncDiff.added.map((id) => (
                        <li key={id}>+ {id}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {syncDiff.removed.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-red-600">
                      移除 {syncDiff.removed.length} 个(上游已下线)
                    </p>
                    <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-muted-foreground">
                      {syncDiff.removed.map((id) => (
                        <li key={id}>− {id}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )
          ) : null
        }
        confirmText={
          syncDiff && syncDiff.added.length === 0 && syncDiff.removed.length === 0
            ? "知道了"
            : "确认同步"
        }
        destructive={!!syncDiff && syncDiff.removed.length > 0}
        loading={applyingSync}
        onConfirm={() => {
          if (syncDiff && syncDiff.added.length === 0 && syncDiff.removed.length === 0) {
            setSyncDiff(null);
            return;
          }
          void applySync();
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 调用审计 Tab                                                        */
/* ------------------------------------------------------------------ */

type KeyAuditRowWithOwner = ApiUsageAudit["keys"][number];
type IpAuditRow = ApiUsageAudit["ips"][number];
type ModelAuditRow = ApiUsageAudit["models"][number];
type RecentCallRow = ApiUsageAudit["recent"][number];

function AuditTab({ audit }: { audit: ApiUsageAudit }) {
  return (
    <Card>
      <CardContent>
        <Tabs defaultValue="keys">
          <TabsList>
            <TabsTrigger value="keys">按密钥</TabsTrigger>
            <TabsTrigger value="ips">按 IP</TabsTrigger>
            <TabsTrigger value="models">按模型</TabsTrigger>
            <TabsTrigger value="recent">最近调用</TabsTrigger>
          </TabsList>

          <TabsContent value="keys">
            <KeysTable rows={audit.keys} />
          </TabsContent>
          <TabsContent value="ips">
            <IpsTable rows={audit.ips} />
          </TabsContent>
          <TabsContent value="models">
            <ModelsTable rows={audit.models} />
          </TabsContent>
          <TabsContent value="recent">
            <RecentTable rows={audit.recent} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

const keyColumns: DataTableColumn<KeyAuditRowWithOwner>[] = [
  {
    key: "key",
    header: "密钥 / 用户",
    render: (row) => (
      <>
        <p className="font-mono text-[12px] text-foreground">
          {row.keyPrefix || row.keyId.slice(0, 8)}…
        </p>
        <p className="text-[11px] text-muted-foreground">
          {row.userId ? (
            <Link
              href={`/admin/accounts?focus=${row.userId}`}
              className="transition-colors hover:text-brand hover:underline"
            >
              {row.displayName || "—"}
              {row.email ? `（${row.email}）` : ""}
            </Link>
          ) : (
            <>
              {row.displayName || "—"}
              {row.email ? `（${row.email}）` : ""}
            </>
          )}
        </p>
      </>
    ),
    sortValue: (row) => row.keyPrefix || row.keyId,
    csvValue: (row) => row.keyPrefix || row.keyId,
  },
  {
    key: "count",
    header: "次数",
    render: (row) => formatNumber(row.count),
    sortValue: (row) => row.count,
    className: "tabular-nums",
  },
  {
    key: "tokens",
    header: "Token",
    render: (row) => formatNumber(row.totalTokens),
    sortValue: (row) => row.totalTokens,
    className: "tabular-nums",
  },
  {
    key: "cost",
    header: "消耗",
    render: (row) => formatCredits(row.cost),
    sortValue: (row) => row.cost,
    className: "tabular-nums",
  },
  {
    key: "lastIp",
    header: "最近 IP",
    render: (row) => (
      <span className="font-mono text-[12px] text-muted-foreground">
        {row.lastIp || "—"}
      </span>
    ),
    sortValue: (row) => row.lastIp,
  },
  {
    key: "lastAt",
    header: "最近调用",
    render: (row) => (
      <span className="text-[12px] text-muted-foreground">
        {formatTime(row.lastAt)}
      </span>
    ),
    sortValue: (row) => row.lastAt ?? 0,
  },
];

function KeysTable({ rows }: { rows: KeyAuditRowWithOwner[] }) {
  return (
    <DataTable
      rows={rows}
      columns={keyColumns}
      rowKey={(row) => row.keyId}
      searchPlaceholder="搜索密钥前缀 / 用户 / 邮箱"
      searchText={(row) =>
        `${row.keyPrefix} ${row.displayName} ${row.email}`
      }
      exportFileName="api-usage-keys.csv"
      emptyText="暂无数据"
    />
  );
}

const ipColumns: DataTableColumn<IpAuditRow>[] = [
  {
    key: "ip",
    header: "IP",
    render: (row) => (
      <Link
        href={`/admin/assoc?ip=${encodeURIComponent(row.ip)}`}
        className="font-mono text-[12px] text-foreground transition-colors hover:text-brand hover:underline"
        title="在关联风控中查看此 IP"
      >
        {row.ip}
      </Link>
    ),
    sortValue: (row) => row.ip,
  },
  {
    key: "count",
    header: "次数",
    render: (row) => formatNumber(row.count),
    sortValue: (row) => row.count,
    className: "tabular-nums",
  },
  {
    key: "tokens",
    header: "Token",
    render: (row) => formatNumber(row.totalTokens),
    sortValue: (row) => row.totalTokens,
    className: "tabular-nums",
  },
  {
    key: "cost",
    header: "消耗",
    render: (row) => formatCredits(row.cost),
    sortValue: (row) => row.cost,
    className: "tabular-nums",
  },
  {
    key: "lastKey",
    header: "最近密钥",
    render: (row) => (
      <span className="font-mono text-[12px] text-muted-foreground">
        {row.lastKeyPrefix || "—"}
      </span>
    ),
    sortValue: (row) => row.lastKeyPrefix,
  },
  {
    key: "lastAt",
    header: "最近调用",
    render: (row) => (
      <span className="text-[12px] text-muted-foreground">
        {formatTime(row.lastAt)}
      </span>
    ),
    sortValue: (row) => row.lastAt ?? 0,
  },
];

function IpsTable({ rows }: { rows: IpAuditRow[] }) {
  return (
    <DataTable
      rows={rows}
      columns={ipColumns}
      rowKey={(row) => row.ip}
      searchPlaceholder="搜索 IP / 密钥前缀"
      searchText={(row) => `${row.ip} ${row.lastKeyPrefix}`}
      exportFileName="api-usage-ips.csv"
      emptyText="暂无数据"
    />
  );
}

const modelColumns: DataTableColumn<ModelAuditRow>[] = [
  {
    key: "model",
    header: "模型",
    render: (row) => (
      <span className="font-mono text-[12px] text-foreground">{row.model}</span>
    ),
    sortValue: (row) => row.model,
  },
  {
    key: "count",
    header: "次数",
    render: (row) => formatNumber(row.count),
    sortValue: (row) => row.count,
    className: "tabular-nums",
  },
  {
    key: "tokens",
    header: "Token",
    render: (row) => formatNumber(row.totalTokens),
    sortValue: (row) => row.totalTokens,
    className: "tabular-nums",
  },
  {
    key: "cost",
    header: "消耗",
    render: (row) => formatCredits(row.cost),
    sortValue: (row) => row.cost,
    className: "tabular-nums",
  },
];

function ModelsTable({ rows }: { rows: ModelAuditRow[] }) {
  return (
    <DataTable
      rows={rows}
      columns={modelColumns}
      rowKey={(row) => row.model}
      searchPlaceholder="搜索模型"
      searchText={(row) => row.model}
      exportFileName="api-usage-models.csv"
      emptyText="暂无数据"
    />
  );
}

/** HTTP 状态码徽标:2xx 绿 / 429 琥珀 / 4xx 灰 / 5xx 红 / 缺省 —。 */
function StatusBadge({ status }: { status: number | undefined }) {
  if (status == null)
    return <span className="text-[11px] text-muted-foreground">—</span>;
  const variant: "success" | "warning" | "danger" | "secondary" =
    status >= 200 && status < 300
      ? "success"
      : status === 429
        ? "warning"
        : status >= 500
          ? "danger"
          : "secondary";
  return (
    <Badge variant={variant} className="tabular-nums">
      {status}
    </Badge>
  );
}

const recentColumns: DataTableColumn<RecentCallRow>[] = [
  {
    key: "time",
    header: "时间",
    render: (row) => (
      <span className="text-[12px] text-muted-foreground">
        {formatTime(row.ts)}
      </span>
    ),
    sortValue: (row) => row.ts,
  },
  {
    key: "ip",
    header: "IP",
    render: (row) => (
      <Link
        href={`/admin/assoc?ip=${encodeURIComponent(row.ip)}`}
        className="font-mono text-[12px] text-muted-foreground transition-colors hover:text-brand hover:underline"
        title="在关联风控中查看此 IP"
      >
        {row.ip}
      </Link>
    ),
    sortValue: (row) => row.ip,
  },
  {
    key: "key",
    header: "密钥 / 用户",
    render: (row) => (
      <>
        <span className="font-mono text-[12px] text-foreground">
          {row.keyPrefix || "—"}
        </span>
        {row.displayName ? (
          <Link
            href={`/admin/accounts?focus=${row.userId}`}
            className="ml-1 text-[11px] text-muted-foreground transition-colors hover:text-brand hover:underline"
          >
            {row.displayName}
          </Link>
        ) : null}
      </>
    ),
    sortValue: (row) => row.keyPrefix,
  },
  {
    key: "model",
    header: "模型",
    render: (row) => (
      <span className="font-mono text-[12px] text-muted-foreground">
        {row.model}
      </span>
    ),
    sortValue: (row) => row.model,
  },
  {
    key: "endpoint",
    header: "类型",
    render: (row) => (
      <span className="text-[11px] text-muted-foreground">{row.endpoint}</span>
    ),
    sortValue: (row) => row.endpoint,
  },
  {
    key: "app",
    header: "App",
    render: (row) => (
      <span className="text-[11px] text-muted-foreground">
        {row.app || "—"}
      </span>
    ),
    sortValue: (row) => row.app ?? "",
  },
  {
    key: "status",
    header: "状态",
    render: (row) => <StatusBadge status={row.status} />,
    sortValue: (row) => row.status ?? 0,
  },
  {
    key: "tokens",
    header: "Token（入/出）",
    render: (row) => (
      <span className="text-[12px] tabular-nums">
        {formatNumber(row.inputTokens)} / {formatNumber(row.outputTokens)}
      </span>
    ),
    sortValue: (row) => row.inputTokens + row.outputTokens,
    csvValue: (row) => `${row.inputTokens}/${row.outputTokens}`,
  },
  {
    key: "latency",
    header: "耗时",
    render: (row) => (
      <span className="text-[12px] tabular-nums text-muted-foreground">
        {row.latencyMs != null ? formatMs(row.latencyMs) : "—"}
      </span>
    ),
    sortValue: (row) => row.latencyMs ?? 0,
  },
  {
    key: "bucket",
    header: "额度来源",
    render: (row) => <BucketTag call={row} />,
    sortValue: (row) =>
      (row.paidCredits ?? 0) * 3 +
      (row.freeCredits ?? 0) * 2 +
      (row.planCredits ?? 0),
  },
  {
    key: "cost",
    header: "消耗",
    render: (row) => formatCredits(row.cost),
    sortValue: (row) => row.cost,
    className: "tabular-nums",
  },
];

function RecentTable({ rows }: { rows: RecentCallRow[] }) {
  const [selected, setSelected] = useState<RecentCallRow | null>(null);
  const columns = useMemo<DataTableColumn<RecentCallRow>[]>(
    () => [
      ...recentColumns,
      {
        key: "detail",
        header: "",
        render: (row) => (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => setSelected(row)}
          >
            详情
          </Button>
        ),
      },
    ],
    [],
  );
  return (
    <>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => `${row.ts}-${row.ip}-${row.model}`}
        searchPlaceholder="搜索 IP / 模型 / 密钥 / 用户"
        searchText={(row) =>
          `${row.ip} ${row.model} ${row.keyPrefix} ${row.displayName}`
        }
        exportFileName="api-usage-recent.csv"
        emptyText="暂无数据"
      />
      <CallDetailDrawer call={selected} onClose={() => setSelected(null)} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 共享子组件                                                          */
/* ------------------------------------------------------------------ */

function PriceInput({
  value,
  onChange,
  label,
}: {
  value: number | undefined;
  onChange: (value: number) => void;
  label: string;
}) {
  return (
    <input
      type="number"
      step="0.01"
      value={value ?? ""}
      onChange={(event) => onChange(Number(event.target.value))}
      className="w-20 rounded-md border border-input bg-background px-2 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      placeholder="0"
      aria-label={label}
    />
  );
}

/* 逐账号额度设置已收编进账号中心(/admin/accounts),UserQuotaRow 已移除。 */

/* ------------------------------------------------------------------ */
/* 调用详情抽屉(全链路排障)                                            */
/* ------------------------------------------------------------------ */

function buildCurl(call: RecentCallRow, origin: string): string {
  const isAnthropic = call.endpoint === "anthropic";
  const path = isAnthropic ? "/api/v1/messages" : "/api/v1/chat/completions";
  const url = `${origin}${path}`;
  const body = isAnthropic
    ? {
        model: call.model,
        max_tokens: 1024,
        messages: [{ role: "user", content: "你好" }],
      }
    : {
        model: call.model,
        messages: [{ role: "user", content: "你好" }],
      };
  const lines = [
    `curl -X POST "${url}" \\`,
    `  -H "Content-Type: application/json" \\`,
  ];
  if (isAnthropic) {
    lines.push(`  -H "x-api-key: $TELOS_API_KEY" \\`);
    lines.push(`  -H "anthropic-version: 2023-06-01" \\`);
  } else {
    lines.push(`  -H "Authorization: Bearer $TELOS_API_KEY" \\`);
  }
  lines.push(`  -d '${JSON.stringify(body)}'`);
  return lines.join("\n");
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border/60 py-2 last:border-0">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-xs text-foreground">
        {children}
      </span>
    </div>
  );
}

function CallDetailDrawer({
  call,
  onClose,
}: {
  call: RecentCallRow | null;
  onClose: () => void;
}) {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://boyai.icu";

  function copyCurl() {
    if (!call) return;
    void navigator.clipboard
      .writeText(buildCurl(call, origin))
      .then(() => toast.success("已复制 cURL"))
      .catch(() => toast.error("复制失败"));
  }

  const cached = call?.cachedTokens ?? 0;

  return (
    <Sheet open={call !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        {call ? (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                调用详情
                <StatusBadge status={call.status} />
              </SheetTitle>
              <SheetDescription>
                {formatTime(call.ts)} · {call.endpoint}
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-4 px-4 pb-6">
              <div>
                {call.error ? (
                  <div className="mb-3 rounded-md border border-red-200 bg-red-50 p-3">
                    <p className="text-xs font-semibold text-red-700">
                      上游错误
                    </p>
                    <p className="mt-1 break-words font-mono text-[11px] text-red-600">
                      {call.error}
                    </p>
                  </div>
                ) : null}

                <DetailRow label="模型">
                  <span className="font-mono">{call.model}</span>
                </DetailRow>
                <DetailRow label="用户">
                  {call.userId ? (
                    <Link
                      href={`/admin/accounts?focus=${call.userId}`}
                      className="text-brand hover:underline"
                      onClick={onClose}
                    >
                      {call.displayName || call.userId}
                    </Link>
                  ) : (
                    "—"
                  )}
                </DetailRow>
                <DetailRow label="密钥前缀">
                  <span className="font-mono">{call.keyPrefix || "—"}</span>
                </DetailRow>
                <DetailRow label="IP">
                  <Link
                    href={`/admin/assoc?ip=${encodeURIComponent(call.ip)}`}
                    className="font-mono text-brand hover:underline"
                    onClick={onClose}
                  >
                    {call.ip}
                  </Link>
                </DetailRow>
                <DetailRow label="总耗时">
                  {call.latencyMs != null
                    ? formatMs(call.latencyMs)
                    : "—"}
                </DetailRow>
                <DetailRow label="首字耗时 (TTFT)">
                  {call.ttftMs != null ? formatMs(call.ttftMs) : "—"}
                </DetailRow>
                <DetailRow label="Token(入 / 出)">
                  <span className="tabular-nums">
                    {formatNumber(call.inputTokens)} /{" "}
                    {formatNumber(call.outputTokens)}
                  </span>
                </DetailRow>
                <DetailRow label="缓存命中">
                  <span className="tabular-nums">
                    {cached > 0 ? formatNumber(cached) : "—"}
                  </span>
                </DetailRow>
                <DetailRow label="消耗额度">
                  <span className="tabular-nums">{formatCredits(call.cost)}</span>
                </DetailRow>
                <DetailRow label="客户端 App">{call.app || "—"}</DetailRow>
                <DetailRow label="实际倍率(结算时)">
                  {call.priceMultiplier != null || call.usageRate != null ? (
                    <span className="tabular-nums">
                      平台 ×{call.priceMultiplier ?? 1} · 账号/密钥 ×
                      {call.usageRate ?? 1} = 总计 ×
                      {Number(
                        (
                          (call.priceMultiplier ?? 1) * (call.usageRate ?? 1)
                        ).toFixed(4),
                      )}
                    </span>
                  ) : (
                    "—"
                  )}
                </DetailRow>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    一键复现 cURL
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-[11px]"
                    onClick={copyCurl}
                  >
                    <Copy />
                    复制
                  </Button>
                </div>
                <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[10px] leading-relaxed text-muted-foreground">
                  {buildCurl(call, origin)}
                </pre>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  把 <code>$TELOS_API_KEY</code> 换成你的密钥即可复现这次调用。
                </p>
              </div>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* 在线调试沙盒(Playground)                                            */
/* ------------------------------------------------------------------ */

function PlaygroundDrawer({
  open,
  onOpenChange,
  models,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: AdminApiOverview["models"];
}) {
  const enabledModels = useMemo(
    () => models.filter((m) => m.enabled && m.billing === "token"),
    [models],
  );
  const [modelId, setModelId] = useState("");
  const [prompt, setPrompt] = useState("用一句话介绍你自己");
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ttft, setTtft] = useState<number | null>(null);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const [usage, setUsage] = useState<{
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
  } | null>(null);

  const effectiveModelId = modelId || enabledModels[0]?.id || "";
  const model = models.find((m) => m.id === effectiveModelId);
  const estCost =
    usage && model
      ? ((usage.inputTokens - usage.cachedTokens) * (model.inputPrice ?? 0) +
          usage.cachedTokens *
            (model.cacheEnabled === false
              ? (model.inputPrice ?? 0)
              : (model.cachePrice ?? 0)) +
          usage.outputTokens * (model.outputPrice ?? 0)) /
        1_000_000
      : null;

  async function run() {
    if (!effectiveModelId) {
      toast.error("请选择模型");
      return;
    }
    setRunning(true);
    setOutput("");
    setError(null);
    setTtft(null);
    setTotalMs(null);
    setUsage(null);
    const startedAt = Date.now();
    let ttftLocal: number | null = null;
    try {
      const response = await fetch("/api/admin/playground", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: effectiveModelId, prompt }),
      });
      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(data.error ?? `请求失败(${response.status})`);
        setRunning(false);
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let acc = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n");
        buffer = parts.pop() ?? "";
        for (const line of parts) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const obj = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
              usage?: {
                prompt_tokens?: number;
                completion_tokens?: number;
                prompt_tokens_details?: { cached_tokens?: number };
              };
            };
            const delta = obj.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta) {
              if (ttftLocal === null) {
                ttftLocal = Date.now() - startedAt;
                setTtft(ttftLocal);
              }
              acc += delta;
              setOutput(acc);
            }
            if (obj.usage) {
              setUsage({
                inputTokens: obj.usage.prompt_tokens ?? 0,
                outputTokens: obj.usage.completion_tokens ?? 0,
                cachedTokens:
                  obj.usage.prompt_tokens_details?.cached_tokens ?? 0,
              });
            }
          } catch {
            // 忽略半包 / 非 JSON 行
          }
        }
      }
      setTotalMs(Date.now() - startedAt);
    } catch {
      setError("网络异常或流式连接中断");
    } finally {
      setRunning(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <FlaskConical className="size-4 text-brand" />
            在线调试沙盒
          </SheetTitle>
          <SheetDescription>
            选模型 + 输入 prompt,走真实转发管线(计入你自己的额度并写审计),用于改价
            / 改上游后 3 秒验证"通不通、快不快、计费准不准"。
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-6">
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">模型</span>
            <Select
              value={effectiveModelId}
              onChange={(e) => setModelId(e.target.value)}
              aria-label="调试模型"
            >
              {enabledModels.length === 0 ? (
                <option value="">无可用模型</option>
              ) : (
                enabledModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}（{m.id}）
                  </option>
                ))
              )}
            </Select>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Prompt</span>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="输入要发送的消息…"
            />
          </div>

          <Button onClick={run} disabled={running || !effectiveModelId}>
            {running ? <Loader2 className="animate-spin" /> : <Play />}
            {running ? "运行中…" : "运行"}
          </Button>

          {/* 实时指标 */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-md border border-border p-2 text-center">
              <p className="text-[10px] text-muted-foreground">首字 TTFT</p>
              <p className="text-sm font-semibold tabular-nums text-foreground">
                {ttft != null ? `${formatNumber(ttft)}ms` : "—"}
              </p>
            </div>
            <div className="rounded-md border border-border p-2 text-center">
              <p className="text-[10px] text-muted-foreground">总耗时</p>
              <p className="text-sm font-semibold tabular-nums text-foreground">
                {totalMs != null ? formatMs(totalMs) : "—"}
              </p>
            </div>
            <div className="rounded-md border border-border p-2 text-center">
              <p className="text-[10px] text-muted-foreground">预估消耗</p>
              <p className="text-sm font-semibold tabular-nums text-foreground">
                {estCost != null ? `$${estCost.toFixed(5)}` : "—"}
              </p>
            </div>
          </div>

          {usage ? (
            <p className="text-[11px] text-muted-foreground">
              Token:输入 {formatNumber(usage.inputTokens)} · 输出{" "}
              {formatNumber(usage.outputTokens)}
              {usage.cachedTokens > 0
                ? ` · 缓存命中 ${formatNumber(usage.cachedTokens)}`
                : ""}
            </p>
          ) : null}

          {error ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-3">
              <p className="text-xs font-semibold text-red-700">调用失败</p>
              <p className="mt-1 break-words font-mono text-[11px] text-red-600">
                {error}
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">输出</span>
            <div className="min-h-24 whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground">
              {output || (
                <span className="text-muted-foreground">
                  {running ? "等待响应…" : "运行后在此显示流式结果"}
                </span>
              )}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
