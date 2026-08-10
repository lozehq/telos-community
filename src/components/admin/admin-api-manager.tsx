"use client";

import { useState } from "react";
import { Loader2, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
 * Admin API management: upstream config, per-model pricing/enable, manual
 * health check, default quota, and per-user quota adjustment.
 */
export function AdminApiManager({ overview, defaultQuota, users }: Props) {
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
  const [message, setMessage] = useState("");

  function updateModel(index: number, patch: Partial<ModelConfig>) {
    setModels((prev) =>
      prev.map((model, i) => (i === index ? { ...model, ...patch } : model)),
    );
  }

  async function saveConfig() {
    setSavingConfig(true);
    setMessage("");
    try {
      const payload: {
        models: ModelConfig[];
        defaultQuota: number;
        upstream?: { baseUrl: string; apiKey: string };
      } = { models, defaultQuota: defaultQuotaCredits };
      // Only send upstream if the admin typed something (avoid wiping the key).
      if (baseUrl || apiKey) {
        payload.upstream = { baseUrl, apiKey };
      }
      const response = await fetch("/api/admin/api-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setMessage(response.ok ? "已保存" : "保存失败");
      if (response.ok) setApiKey("");
    } catch {
      setMessage("网络异常");
    } finally {
      setSavingConfig(false);
    }
  }

  async function runHealthCheck() {
    setChecking(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/model-health", {
        method: "POST",
      });
      if (response.ok) {
        setMessage("检测完成，刷新页面查看最新状态");
      } else {
        setMessage("检测失败");
      }
    } catch {
      setMessage("网络异常");
    } finally {
      setChecking(false);
    }
  }

  async function syncFromUpstream() {
    setSyncing(true);
    setMessage("");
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
        if (Array.isArray(data.models)) {
          setModels(data.models);
        }
        const addedCount = data.added?.length ?? 0;
        const removedCount = data.removed?.length ?? 0;
        const parts: string[] = [];
        if (addedCount > 0) {
          parts.push(`新增 ${addedCount} 个（${data.added?.join("、")}）`);
        }
        if (removedCount > 0) {
          parts.push(`移除 ${removedCount} 个（${data.removed?.join("、")}）`);
        }
        setMessage(
          parts.length > 0
            ? `已与上游对齐：${parts.join("；")}，现共 ${data.total} 个模型`
            : `已是最新：与上游一致，共 ${data.total} 个模型`,
        );
      } else {
        setMessage(data.error ?? "同步失败");
      }
    } catch {
      setMessage("网络异常");
    } finally {
      setSyncing(false);
    }
  }

  async function applyPriceMultiplier() {
    setApplyingMultiplier(true);
    setMessage("");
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
          setModels(data.models);
        }
        if (typeof data.multiplier === "number") {
          setPriceMultiplier(data.multiplier);
        }
        setMessage(
          `已应用 ×${data.multiplier} 倍率：全部模型价格已按“真实价 × ${data.multiplier}”更新`,
        );
      } else {
        setMessage(data.error ?? "设置倍率失败");
      }
    } catch {
      setMessage("网络异常");
    } finally {
      setApplyingMultiplier(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          API 服务
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          上游状态：
          <span
            className={
              overview.upstreamConfigured
                ? "font-medium text-emerald-600"
                : "font-medium text-red-600"
            }
          >
            {overview.upstreamConfigured ? "已配置" : "未配置"}
          </span>
          　·　今日 {overview.dailyTokens} tokens / {formatCredits(overview.dailyCost)} 额度
        </p>
      </div>

      {message ? (
        <p className="rounded-lg bg-neutral-900 px-3 py-2 text-sm text-white">
          {message}
        </p>
      ) : null}

      {/* Upstream + default quota */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-neutral-900">上游配置</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-xs text-neutral-500">上游 Base URL</span>
            <Input
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="http://220.160.33.23:3456"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs text-neutral-500">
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
            <span className="text-xs text-neutral-500">默认额度（新用户）</span>
            <Input
              type="number"
              step="0.5"
              value={defaultQuotaCredits}
              onChange={(event) =>
                setDefaultQuotaCredits(Number(event.target.value))
              }
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={saveConfig} disabled={savingConfig}>
            {savingConfig ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}
            保存配置
          </Button>
          <Button variant="outline" onClick={runHealthCheck} disabled={checking}>
            {checking ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            全部检测
          </Button>
          <Button variant="outline" onClick={syncFromUpstream} disabled={syncing}>
            {syncing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            同步上游模型
          </Button>
        </div>
      </section>

      {/* Platform price multiplier (credit burn rate) */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-neutral-900">消耗倍率</h2>
        <p className="mt-1 text-xs text-neutral-500">
          所有模型价格 = 真实厂商价 × 倍率。倍率越大，额度消耗越快。一键应用到全部模型（基于基础价重算，不会叠加）。
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="space-y-1.5">
            <span className="text-xs text-neutral-500">当前倍率</span>
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-neutral-400">×</span>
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
                  "rounded-md border px-2.5 py-1 text-xs transition",
                  priceMultiplier === preset
                    ? "border-violet-500 bg-violet-50 text-violet-700"
                    : "border-neutral-200 text-neutral-600 hover:bg-neutral-50",
                )}
              >
                ×{preset}
              </button>
            ))}
          </div>
          <Button
            onClick={applyPriceMultiplier}
            disabled={applyingMultiplier || !(priceMultiplier > 0)}
          >
            {applyingMultiplier ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}
            一键应用倍率
          </Button>
        </div>
      </section>

      {/* Per-model pricing table */}
      <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="border-b border-neutral-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-neutral-900">
            模型价格（{overview.enabledModelCount}/{overview.modelCount} 启用）
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-neutral-100 bg-neutral-50 text-xs text-neutral-400 uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">模型</th>
                <th className="px-3 py-2 font-medium">计费</th>
                <th className="px-3 py-2 font-medium">输入</th>
                <th className="px-3 py-2 font-medium">输出</th>
                <th className="px-3 py-2 font-medium">缓存</th>
                <th className="px-3 py-2 font-medium">按次价</th>
                <th className="px-3 py-2 font-medium">状态</th>
                <th className="px-3 py-2 font-medium">启用</th>
              </tr>
            </thead>
            <tbody>
              {models.map((model, index) => (
                <tr
                  key={model.id}
                  className="border-b border-neutral-50 last:border-0"
                >
                  <td className="px-3 py-2">
                    <p className="font-medium text-neutral-900">{model.label}</p>
                    <p className="font-mono text-[11px] text-neutral-400">
                      {model.id}
                    </p>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={model.billing}
                      onChange={(event) =>
                        updateModel(index, {
                          billing: event.target.value as "token" | "request",
                        })
                      }
                      className="rounded-md border border-neutral-200 px-2 py-1 text-xs"
                    >
                      <option value="token">按量</option>
                      <option value="request">按次</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <PriceInput
                      value={model.inputPrice}
                      onChange={(value) =>
                        updateModel(index, { inputPrice: value })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <PriceInput
                      value={model.outputPrice}
                      onChange={(value) =>
                        updateModel(index, { outputPrice: value })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <PriceInput
                      value={model.cachePrice}
                      onChange={(value) =>
                        updateModel(index, { cachePrice: value })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <PriceInput
                      value={model.requestPrice}
                      onChange={(value) =>
                        updateModel(index, { requestPrice: value })
                      }
                    />
                  </td>
                  <td className="px-3 py-2">
                    <ModelStatusBars
                      status={health[model.id]?.status ?? "unknown"}
                    />
                    <span className="ml-2 text-[11px] text-neutral-400">
                      {health[model.id]?.latencyMs != null
                        ? `${health[model.id]?.latencyMs}ms`
                        : "—"}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={model.enabled}
                      onChange={(event) =>
                        updateModel(index, { enabled: event.target.checked })
                      }
                      className="size-4 accent-violet-600"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Per-user quota */}
      <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="border-b border-neutral-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-neutral-900">用户额度</h2>
        </div>
        <div className="divide-y divide-neutral-100">
          {users.map((user) => (
            <UserQuotaRow key={user.id} user={user} />
          ))}
        </div>
      </section>
    </div>
  );
}

function PriceInput({
  value,
  onChange,
}: {
  value: number | undefined;
  onChange: (value: number) => void;
}) {
  return (
    <input
      type="number"
      step="0.01"
      value={value ?? ""}
      onChange={(event) => onChange(Number(event.target.value))}
      className="w-20 rounded-md border border-neutral-200 px-2 py-1 text-xs"
      placeholder="0"
    />
  );
}

function UserQuotaRow({ user }: { user: AdminUserListItem }) {
  const [limit, setLimit] = useState<number | "">("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save() {
    if (limit === "") return;
    setSaving(true);
    setSaved(false);
    try {
      const response = await fetch("/api/admin/quota", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, limitCredits: Number(limit) }),
      });
      if (response.ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 1500);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-neutral-900">
          {user.displayName}
        </p>
        <p className="truncate text-xs text-neutral-400">{user.email}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <input
          type="number"
          step="1"
          value={limit}
          onChange={(event) =>
            setLimit(event.target.value === "" ? "" : Number(event.target.value))
          }
          placeholder="设额度"
          className="w-24 rounded-md border border-neutral-200 px-2 py-1 text-xs"
        />
        <Button size="sm" variant="outline" onClick={save} disabled={saving}>
          {saving ? "…" : saved ? "已设" : "设置"}
        </Button>
      </div>
    </div>
  );
}
