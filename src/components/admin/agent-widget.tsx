"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AgentChatPanel,
  type AgentModelOption,
} from "@/components/admin/agent-chat-panel";
import {
  type WatchConfig,
  type WatchLastRun,
} from "@/lib/agent/watch-config";
import { cn } from "@/lib/utils";

/**
 * 管理后台全局悬浮 AI 助手:右下角图标 → 浮动聊天窗(后台任意页面可用)。
 * 聊天状态存内存:切换页面保留、刷新清空,不落库。
 * 面板标题栏的设置入口 → 后台监控设置(定时检查 + 邮件告警)。
 */

type AgentConfigResponse = {
  models: AgentModelOption[];
  watch: { config: WatchConfig; lastRun: WatchLastRun | null };
};

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AgentWidget() {
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [config, setConfig] = useState<AgentConfigResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/agent/config", {
        cache: "no-store",
      });
      if (response.ok) {
        setConfig((await response.json()) as AgentConfigResponse);
      } else {
        toast.error("AI 助手配置加载失败");
      }
    } catch {
      // 忽略瞬时失败,面板保留重试按钮
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // 首次打开时才拉取配置(模型列表 + 监控设置)。
    if (!open || config) return;
    const run = async () => {
      await loadConfig();
    };
    void run();
  }, [open, config, loadConfig]);

  const saveWatchConfig = useCallback(async (next: WatchConfig) => {
    const response = await fetch("/api/admin/agent/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });
    if (!response.ok) {
      const detail = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(detail?.error ?? "保存失败");
    }
    const result = (await response.json()) as { config: WatchConfig };
    setConfig((current) =>
      current
        ? { ...current, watch: { ...current.watch, config: result.config } }
        : current,
    );
    // 保存后刷新 lastRun 展示。
    const refreshed = await fetch("/api/admin/agent/config", {
      cache: "no-store",
    }).catch(() => null);
    if (refreshed?.ok) {
      setConfig((await refreshed.json()) as AgentConfigResponse);
    }
  }, []);

  return (
    <>
      {/* 悬浮按钮 */}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="fixed bottom-6 right-6 z-50 flex size-12 items-center justify-center rounded-full bg-neutral-900 text-violet-300 shadow-lg transition-transform hover:scale-105 hover:bg-neutral-800 md:bottom-8 md:right-8"
        aria-label={open ? "关闭 AI 助手" : "打开 AI 助手"}
        title="AI 助手"
      >
        {open ? <X className="size-5" /> : <Bot className="size-5" />}
      </button>

      {/* 浮动面板:始终挂载(关闭时仅隐藏),聊天状态得以跨页面/开关保留 */}
      <div
        className={cn(
          "fixed bottom-20 right-4 z-50 flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl transition-all duration-200 md:bottom-24 md:right-8",
          expanded
            ? "h-[calc(100svh-6rem)] w-[min(72rem,calc(100vw-2rem))] md:h-[calc(100svh-7rem)]"
            : "h-[min(680px,calc(100svh-7rem))] w-[min(30rem,calc(100vw-2rem))]",
          open
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : "pointer-events-none translate-y-3 scale-[0.98] opacity-0",
        )}
        role="dialog"
        aria-label="AI 助手"
        aria-hidden={!open}
      >
        {config ? (
          <AgentChatPanel
            models={config.models}
            open={open}
            expanded={expanded}
            onToggleExpand={() => setExpanded((value) => !value)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-xs text-muted-foreground">
            {loading ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="size-3.5 animate-spin" />
                正在加载配置…
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void loadConfig()}
                className="rounded-md border border-border px-3 py-1.5 transition-colors hover:bg-muted hover:text-foreground"
              >
                重试加载配置
              </button>
            )}
          </div>
        )}
      </div>

      {/* 监控设置(条件渲染:每次打开重新以最新配置初始化表单) */}
      {settingsOpen && config ? (
        <WatchSettingsDialog
          watch={config.watch}
          onClose={() => setSettingsOpen(false)}
          onSaved={saveWatchConfig}
        />
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------------ */
/* 监控设置弹窗                                                              */
/* ------------------------------------------------------------------------ */

function numberFieldProps(value: string) {
  return {
    value,
    inputMode: "decimal" as const,
    placeholder: "0 = 不监控",
  };
}

function WatchSettingsDialog({
  watch,
  onClose,
  onSaved,
}: {
  watch: { config: WatchConfig; lastRun: WatchLastRun | null };
  onClose: () => void;
  onSaved: (next: WatchConfig) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(watch.config.enabled);
  const [dailyCost, setDailyCost] = useState(
    String(watch.config.dailyCostThreshold || ""),
  );
  const [errorRate, setErrorRate] = useState(
    String(watch.config.errorRatePctThreshold || ""),
  );
  const [modelDown, setModelDown] = useState(watch.config.modelDownNotify);
  const [bigSpender, setBigSpender] = useState(
    String(watch.config.bigSpenderThreshold || ""),
  );
  const [recipients, setRecipients] = useState(
    watch.config.recipients.join(", "),
  );
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      await onSaved({
        enabled,
        dailyCostThreshold: Number(dailyCost) || 0,
        errorRatePctThreshold: Number(errorRate) || 0,
        modelDownNotify: modelDown,
        bigSpenderThreshold: Number(bigSpender) || 0,
        recipients: recipients
          .split(/[,，;；]/)
          .map((item) => item.trim())
          .filter(Boolean),
      });
      toast.success("监控设置已保存");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  const lastRun = watch.lastRun;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>后台监控设置</DialogTitle>
          <DialogDescription>
            每小时自动检查后台数据,命中规则时发邮件提醒;同一规则每天最多提醒一次。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <label className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-foreground">
              启用自动监控
            </span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="size-4 accent-violet-600"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                每日全站消耗阈值(credit)
              </Label>
              <Input
                {...numberFieldProps(dailyCost)}
                onChange={(event) => setDailyCost(event.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                错误率阈值(%)
              </Label>
              <Input
                {...numberFieldProps(errorRate)}
                onChange={(event) => setErrorRate(event.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                单账号日消耗阈值(credit)
              </Label>
              <Input
                {...numberFieldProps(bigSpender)}
                onChange={(event) => setBigSpender(event.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                模型宕机/降级通知
              </Label>
              <label className="flex h-8 items-center gap-2">
                <input
                  type="checkbox"
                  checked={modelDown}
                  onChange={(event) => setModelDown(event.target.checked)}
                  className="size-4 accent-violet-600"
                />
                <span className="text-xs text-muted-foreground">启用</span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              收件邮箱(逗号分隔,留空 = ADMIN_EMAILS)
            </Label>
            <Input
              value={recipients}
              onChange={(event) => setRecipients(event.target.value)}
              placeholder="admin@example.com"
              className="h-8 text-xs"
            />
          </div>

          {lastRun ? (
            <div className="space-y-1 rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
              <p>
                最近检查:{formatTime(lastRun.ranAt)} ·{" "}
                {!lastRun.enabled
                  ? "监控未开启"
                  : lastRun.findings.length > 0
                    ? `发现 ${lastRun.findings.length} 条提醒${
                        lastRun.emailedTo.length > 0
                          ? `,已邮件 ${lastRun.emailedTo.length} 人`
                          : ""
                      }`
                    : "一切正常"}
              </p>
              {lastRun.note ? <p className="text-[11px]">{lastRun.note}</p> : null}
              {lastRun.findings.slice(0, 3).map((finding, index) => (
                <p key={index} className="truncate">
                  · {finding.title}
                </p>
              ))}
            </div>
          ) : null}
        </div>

        <div className="mt-1 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            取消
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
            保存
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
