"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Save, Activity, DownloadCloud } from "lucide-react";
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
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { ModelStatusBars } from "@/components/models/model-status-bars";
import type { ModelConfig } from "@/data/api-models";
import type { AdminApiOverview } from "@/lib/admin";
import type { AdminUserListItem } from "@/lib/user-store";
import { formatCredits } from "@/lib/pricing";
import { cn } from "@/lib/utils";

type Props = {
  overview: AdminApiOverview;
  defaultQuota: number;
  users: AdminUserListItem[];
};

/**
 * Admin API management: upstream config, credit-burn multiplier, per-model
 * pricing/enable, model health, and per-user quota. All writes toast their
 * result and refresh server data; catalog-wide writes require confirmation.
 */
export function AdminApiManager({ overview, defaultQuota, users }: Props) {
  const router = useRouter();

  const [baseUrl, setBaseUrl] = useState(overview.upstreamBaseUrl);
  const [apiKey, setApiKey] = useState("");
  const [defaultQuotaCredits, setDefaultQuotaCredits] = useState(defaultQuota);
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
      requestPrice: model.requestPrice,
      description: model.description,
    })),
  );
  const health = Object.fromEntries(
    overview.models.map((model) => [model.id, model.health]),
  );

  const [savingConfig, setSavingConfig] = useState(false);
  const [checking, setChecking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [priceMultiplier, setPriceMultiplier] = useState(
    overview.priceMultiplier,
  );
  const [applyingMultiplier, setApplyingMultiplier] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmMultiplier, setConfirmMultiplier] = useState(false);

  const enabledCount = models.filter((model) => model.enabled).length;

  function updateModel(index: number, patch: Partial<ModelConfig>) {
    setModels((prev) =>
      prev.map((model, i) => (i === index ? { ...model, ...patch } : model)),
    );
  }

  async function saveConfig() {
    setConfirmSave(false);
    setSavingConfig(true);
    try {
      const payload: {
        models: ModelConfig[];
        defaultQuota: number;
        upstream?: { baseUrl: string; apiKey: string };
      } = { models, defaultQuota: defaultQuotaCredits };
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

  async function syncFromUpstream() {
    setSyncing(true);
    try {
      const response = await fetch("/api/admin/api-config", { method: "PUT" });
      const data = (await response.json().catch(() => ({}))) as {
        added?: string[];
        removed?: string[];
        total?: number;
        models?: ModelConfig[];
        error?: string;
      };
      if (response.ok) {
        if (Array.isArray(data.models)) setModels(data.models);
        const added = data.added?.length ?? 0;
        const removed = data.removed?.length ?? 0;
        if (added || removed) {
          toast.success(
            `已与上游对齐：新增 ${added} · 移除 ${removed}，现共 ${data.total} 个`,
          );
        } else {
          toast.success(`已是最新：与上游一致，共 ${data.total} 个模型`);
        }
        router.refresh();
      } else {
        toast.error(data.error ?? "同步失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setSyncing(false);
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
        if (Array.isArray(data.models)) setModels(data.models);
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
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-neutral-950">
            API 服务
          </h2>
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
            onClick={syncFromUpstream}
            disabled={syncing}
          >
            {syncing ? (
              <Loader2 className="animate-spin" />
            ) : (
              <DownloadCloud />
            )}
            同步上游模型
          </Button>
        </CardFooter>
      </Card>

      {/* Multiplier */}
      <Card>
        <CardHeader>
          <CardTitle>消耗倍率</CardTitle>
          <CardDescription>
            所有模型价格 = 真实厂商价 × 倍率。倍率越大额度消耗越快；基于基础价重算，不会叠加。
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
                      : "border-border text-neutral-600 hover:bg-neutral-50",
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

      {/* Model pricing table */}
      <Card>
        <CardHeader>
          <CardTitle>
            模型价格
            <Badge variant="secondary" className="ml-2">
              {enabledCount}/{models.length} 启用
            </Badge>
          </CardTitle>
          <CardDescription>
            改动仅暂存于本页，点上方「保存配置」后才生效。价格单位：USD / 1M tokens。
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>模型</TableHead>
                <TableHead>计费</TableHead>
                <TableHead>输入</TableHead>
                <TableHead>输出</TableHead>
                <TableHead>缓存</TableHead>
                <TableHead>按次价</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>启用</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.map((model, index) => (
                <TableRow key={model.id}>
                  <TableCell>
                    <p className="font-medium text-neutral-900">
                      {model.label}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {model.id}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Select
                      value={model.billing}
                      onChange={(event) =>
                        updateModel(index, {
                          billing: event.target.value as "token" | "request",
                        })
                      }
                      className="h-8 w-20"
                      aria-label={`${model.label} 计费方式`}
                    >
                      <option value="token">按量</option>
                      <option value="request">按次</option>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <PriceInput
                      label={`${model.label} 输入价`}
                      value={model.inputPrice}
                      onChange={(value) =>
                        updateModel(index, { inputPrice: value })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <PriceInput
                      label={`${model.label} 输出价`}
                      value={model.outputPrice}
                      onChange={(value) =>
                        updateModel(index, { outputPrice: value })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <PriceInput
                      label={`${model.label} 缓存价`}
                      value={model.cachePrice}
                      onChange={(value) =>
                        updateModel(index, { cachePrice: value })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <PriceInput
                      label={`${model.label} 按次价`}
                      value={model.requestPrice}
                      onChange={(value) =>
                        updateModel(index, { requestPrice: value })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <ModelStatusBars
                        status={health[model.id]?.status ?? "unknown"}
                      />
                      <span className="text-[11px] text-muted-foreground">
                        {health[model.id]?.latencyMs != null
                          ? `${health[model.id]?.latencyMs}ms`
                          : "—"}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <input
                      type="checkbox"
                      checked={model.enabled}
                      onChange={(event) =>
                        updateModel(index, { enabled: event.target.checked })
                      }
                      className="size-4 accent-violet-600"
                      aria-label={`${model.label} 启用`}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Per-user quota */}
      <Card>
        <CardHeader>
          <CardTitle>用户额度</CardTitle>
          <CardDescription>
            逐个设置用户的总额度（credits）。修改立即生效。
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 py-0">
          <div className="divide-y divide-border">
            {users.map((user) => (
              <UserQuotaRow key={user.id} user={user} onSaved={() => router.refresh()} />
            ))}
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmSave}
        onOpenChange={setConfirmSave}
        title="保存配置？"
        description="将覆盖上游地址/密钥、默认额度与整张模型价格表。此操作立即对所有用户生效。"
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

function UserQuotaRow({
  user,
  onSaved,
}: {
  user: AdminUserListItem;
  onSaved: () => void;
}) {
  const [limit, setLimit] = useState<number | "">("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (limit === "") return;
    setSaving(true);
    try {
      const response = await fetch("/api/admin/quota", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, limitCredits: Number(limit) }),
      });
      if (response.ok) {
        toast.success(`已设置 ${user.displayName} 的额度为 ${limit}`);
        setLimit("");
        onSaved();
      } else {
        toast.error("设置失败");
      }
    } catch {
      toast.error("网络异常，请重试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-neutral-800">
          {user.displayName}
          {user.role === "admin" ? (
            <Badge variant="violet" className="ml-2">
              管理员
            </Badge>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Input
          type="number"
          step="1"
          value={limit}
          onChange={(event) =>
            setLimit(event.target.value === "" ? "" : Number(event.target.value))
          }
          placeholder="设额度"
          className="h-9 w-28"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={save}
          disabled={saving || limit === ""}
        >
          {saving ? <Loader2 className="animate-spin" /> : null}
          设置
        </Button>
      </div>
    </div>
  );
}
