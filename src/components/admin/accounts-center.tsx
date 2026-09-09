"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Ban,
  ChevronRight,
  Globe,
  KeyRound,
  Loader2,
  MonitorSmartphone,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import type {
  AdminAccountDetail,
  AdminAccountRow,
  LinkedAccount,
} from "@/lib/admin";
import { MEMBER_PLANS } from "@/lib/member-plan-defs";
import { MemberPlanBadge } from "@/components/member-plan-badge";
import { BucketTag } from "@/components/admin/bucket-tag";
import { formatCredits } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import { Select } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";

type PlanFilter = "all" | "free" | "pro" | "ultra";
type StatusFilter = "all" | "banned" | "expired" | "expiring";
type RiskFilter = "all" | "multiIp" | "multiDevice";

function formatTime(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
}

/**
 * 关联账号胶囊列表:展开某个 IP / 设备指纹下"到底是哪些账号"。
 * 本账号高亮且不可点;其余账号点击后切换抽屉到该账号(onSelect)。
 */
function LinkedAccountChips({
  accounts,
  onSelect,
}: {
  accounts: LinkedAccount[];
  onSelect: (userId: string) => void;
}) {
  if (accounts.length === 0) {
    return (
      <p className="mt-1.5 text-[10px] text-muted-foreground">无关联账号记录</p>
    );
  }
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {accounts.map((account) => (
        <button
          key={account.id}
          type="button"
          disabled={account.isSelf}
          onClick={() => onSelect(account.id)}
          title={account.email || account.id}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] transition-colors",
            account.isSelf
              ? "cursor-default border-brand/40 bg-brand/10 text-brand"
              : "border-border text-muted-foreground hover:border-brand hover:text-brand",
          )}
        >
          {account.displayName}
          {account.isSelf ? "（本账号）" : ""}
          {account.banned ? (
            <Badge variant="danger" className="px-1 py-0 text-[9px]">
              封
            </Badge>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/** 有效期徽标:剩 N 天(≤3 红 / ≤7 黄) / 永久 / 已过期。 */
function PlanExpiry({ row }: { row: AdminAccountRow }) {
  if (row.planExpired) {
    return <Badge variant="danger">已过期</Badge>;
  }
  if (row.planId === "free") {
    return <span className="text-[11px] text-muted-foreground">—</span>;
  }
  if (row.planDaysRemaining === null) {
    return <span className="text-[11px] text-muted-foreground">永久</span>;
  }
  const days = row.planDaysRemaining;
  return (
    <Badge variant={days <= 3 ? "danger" : days <= 7 ? "warning" : "secondary"}>
      剩 {days} 天
    </Badge>
  );
}

/** 周期用量 mini 条(5小时/本周/本月)。 */
function WindowMini({ row }: { row: AdminAccountRow }) {
  const items = [
    { label: "5h", window: row.windows.h5 },
    { label: "周", window: row.windows.week },
    { label: "月", window: row.windows.month },
  ].filter((item) => item.window.limit !== null);
  if (items.length === 0) {
    return <span className="text-[11px] text-muted-foreground">不限</span>;
  }
  return (
    <div className="w-32 space-y-1">
      {items.map((item) => {
        const limit = item.window.limit ?? 0;
        const percent =
          limit > 0 ? Math.min(100, (item.window.used / limit) * 100) : 0;
        return (
          <div key={item.label} className="flex items-center gap-1.5">
            <span className="w-4 text-[10px] text-muted-foreground">
              {item.label}
            </span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  "h-full rounded-full",
                  percent > 90 ? "bg-destructive" : "bg-brand",
                )}
                style={{ width: `${percent}%` }}
              />
            </div>
            <span className="w-8 text-right text-[10px] tabular-nums text-muted-foreground">
              {Math.round(percent)}%
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 免费额度已用百分比(0 上限时:有消耗即视为 100%)。 */
function quotaUsedPercent(row: AdminAccountRow): number {
  if (row.limitCredits <= 0) return row.usedCredits > 0 ? 100 : 0;
  return Math.min(100, (row.usedCredits / row.limitCredits) * 100);
}

/** 抽屉内通用行容器。 */
function DrawerSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold tracking-wide text-muted-foreground">
        {title}
      </h4>
      {children}
    </div>
  );
}

/** 套餐 + 时长 分配表单(抽屉)。 */
function PlanForm({
  row,
  onDone,
}: {
  row: AdminAccountRow;
  onDone: () => void;
}) {
  const [planId, setPlanId] = useState(row.planId);
  // 已有生效套餐默认"保持现状":只换档位绝不动原有效期。
  const [days, setDays] = useState(
    row.planId !== "free" && !row.planExpired ? "keep" : "0",
  );
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      // "keep" = 请求体不携带 durationDays,服务端保持原有效期。
      const response = await fetch("/api/admin/member-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          days === "keep"
            ? { userId: row.userId, planId }
            : { userId: row.userId, planId, durationDays: Number(days) || null },
        ),
      });
      if (response.ok) {
        toast.success(
          days === "keep"
            ? "已更新套餐(有效期保持不变)"
            : Number(days) > 0
              ? `已更新套餐(有效期 ${days} 天)`
              : "已更新套餐(永久)",
        );
        onDone();
      } else {
        const data = (await response.json()) as { error?: string };
        toast.error(data.error ?? "设置失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="w-28 shrink-0">
        <Select
          value={planId}
          onChange={(event) => setPlanId(event.target.value)}
          disabled={saving}
          className="h-8 text-xs"
          aria-label="套餐"
        >
          {MEMBER_PLANS.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.label} · {plan.labelZh}
            </option>
          ))}
        </Select>
      </div>
      <div className="w-24 shrink-0">
        <Select
          value={days}
          onChange={(event) => setDays(event.target.value)}
          disabled={saving}
          className="h-8 text-xs"
          aria-label="有效期"
        >
          <option value="keep">保持现状</option>
          <option value="0">永久</option>
          <option value="7">7 天</option>
          <option value="30">30 天</option>
          <option value="90">90 天</option>
          <option value="365">365 天</option>
        </Select>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="h-8 px-2.5 text-xs"
        onClick={save}
        disabled={saving}
      >
        {saving ? <Loader2 className="size-3 animate-spin" /> : "保存套餐"}
      </Button>
    </div>
  );
}

/** 免费额度上限表单(抽屉)。 */
function QuotaForm({
  row,
  onDone,
}: {
  row: AdminAccountRow;
  onDone: () => void;
}) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    const limit = Number(value);
    if (!Number.isFinite(limit) || limit < 0) {
      toast.error("额度必须是 ≥ 0 的数字");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/admin/quota", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: row.userId, limitCredits: limit }),
      });
      if (response.ok) {
        toast.success(`额度上限已设为 ${formatCredits(limit)}`);
        setValue("");
        onDone();
      } else {
        const data = (await response.json()) as { error?: string };
        toast.error(data.error ?? "设置失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <Input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={`当前 ${formatCredits(row.limitCredits)}`}
        className="h-8 w-36 px-2 text-xs"
        type="number"
        min={0}
      />
      <Button
        size="sm"
        variant="outline"
        className="h-8 px-2.5 text-xs"
        onClick={save}
        disabled={saving || value.trim() === ""}
      >
        {saving ? <Loader2 className="size-3 animate-spin" /> : "设额度上限"}
      </Button>
    </div>
  );
}

/** 消耗倍率表单(抽屉)。 */
function RateForm({
  row,
  onDone,
}: {
  row: AdminAccountRow;
  onDone: () => void;
}) {
  const [value, setValue] = useState(String(row.usageRate));
  const [saving, setSaving] = useState(false);

  async function save() {
    const rate = Number(value);
    if (!Number.isFinite(rate) || rate <= 0) {
      toast.error("倍率必须是 > 0 的数字");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/admin/usage-rate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: row.userId, rate }),
      });
      if (response.ok) {
        toast.success(`消耗倍率已设为 ${rate}×`);
        onDone();
      } else {
        const data = (await response.json()) as { error?: string };
        toast.error(data.error ?? "设置失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <Input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="h-8 w-24 px-2 text-xs"
        type="number"
        step="0.1"
        min={0.1}
      />
      <Button
        size="sm"
        variant="outline"
        className="h-8 px-2.5 text-xs"
        onClick={save}
        disabled={saving}
      >
        {saving ? <Loader2 className="size-3 animate-spin" /> : "设倍率"}
      </Button>
    </div>
  );
}

export function AccountsCenter({
  accounts,
  focusUserId,
}: {
  accounts: AdminAccountRow[];
  focusUserId?: string | null;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [planFilter, setPlanFilter] = useState<PlanFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("all");
  const [refreshing, setRefreshing] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(
    focusUserId ?? null,
  );
  const [detail, setDetail] = useState<AdminAccountDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pending, setPending] = useState<
    | { kind: "banUser"; userId: string; name: string }
    | { kind: "unbanUser"; userId: string; name: string }
    | { kind: "resetPassword"; userId: string; name: string }
    | { kind: "setPaid"; userId: string; name: string; paid: boolean }
    | null
  >(null);
  const [acting, setActing] = useState(false);
  const [newPassword, setNewPassword] = useState<string | null>(null);

  const selectedRow = accounts.find((row) => row.userId === selectedId) ?? null;

  // 打开抽屉时拉取详情。
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    fetch(`/api/admin/accounts/${selectedId}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("load failed");
        return (await response.json()) as AdminAccountDetail;
      })
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch(() => {
        if (!cancelled) toast.error("详情加载失败");
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    return accounts.filter((row) => {
      if (planFilter !== "all" && row.planId !== planFilter) return false;
      if (statusFilter === "banned" && !row.banned) return false;
      if (statusFilter === "expired" && !row.planExpired) return false;
      if (
        statusFilter === "expiring" &&
        !(
          !row.planExpired &&
          row.planId !== "free" &&
          row.planDaysRemaining !== null &&
          row.planDaysRemaining <= 7
        )
      ) {
        return false;
      }
      if (riskFilter === "multiIp" && row.ipCount < 3) return false;
      if (riskFilter === "multiDevice" && row.deviceCount < 2) return false;
      if (!q) return true;
      return (
        row.email.toLowerCase().includes(q) ||
        row.displayName.toLowerCase().includes(q) ||
        row.userId.toLowerCase().includes(q)
      );
    });
  }, [accounts, q, planFilter, statusFilter, riskFilter]);

  function refresh() {
    setRefreshing(true);
    router.refresh();
    if (selectedId) {
      // 抽屉打开时也刷新详情。
      fetch(`/api/admin/accounts/${selectedId}`)
        .then(async (response) => {
          if (response.ok) {
            setDetail((await response.json()) as AdminAccountDetail);
          }
        })
        .catch(() => {});
    }
    setTimeout(() => setRefreshing(false), 600);
  }

  async function runPending() {
    if (!pending) return;
    setActing(true);
    try {
      if (pending.kind === "resetPassword") {
        const response = await fetch(`/api/admin/accounts/${pending.userId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "resetPassword" }),
        });
        const data = (await response.json()) as {
          error?: string;
          newPassword?: string;
        };
        if (response.ok && data.newPassword) {
          setNewPassword(data.newPassword);
          toast.success("密码已重置,请立即复制新密码");
        } else {
          toast.error(data.error ?? "重置失败");
        }
      } else if (pending.kind === "setPaid") {
        const response = await fetch(`/api/admin/accounts/${pending.userId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "setPaid", paid: pending.paid }),
        });
        const data = (await response.json()) as { error?: string };
        if (response.ok) {
          toast.success(
            pending.paid
              ? "已标记为付费账号:不限速、不限并发,调用仍按额度正常扣费"
              : "已取消付费标记,恢复默认频率限制",
          );
          refresh();
        } else {
          toast.error(data.error ?? "操作失败");
        }
      } else {
        const response = await fetch("/api/admin/assoc", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: pending.kind,
            userId: pending.userId,
          }),
        });
        const data = (await response.json()) as { error?: string };
        if (response.ok) {
          toast.success(
            pending.kind === "banUser"
              ? "已封号:登录、会话与 API 密钥即刻失效"
              : "已解封该账号",
          );
          refresh();
        } else {
          toast.error(data.error ?? "操作失败");
        }
      }
      setPending(null);
    } catch {
      toast.error("网络异常");
    } finally {
      setActing(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 工具条:搜索 + 过滤 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索昵称 / 邮箱 / 用户ID"
            className="h-9 w-64 pl-8"
          />
        </div>
        <div className="w-28 shrink-0">
          <Select
            value={planFilter}
            onChange={(event) => setPlanFilter(event.target.value as PlanFilter)}
            className="h-9 text-xs"
            aria-label="套餐过滤"
          >
            <option value="all">全部套餐</option>
            {MEMBER_PLANS.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-32 shrink-0">
          <Select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as StatusFilter)
            }
            className="h-9 text-xs"
            aria-label="状态过滤"
          >
            <option value="all">全部状态</option>
            <option value="banned">已封号</option>
            <option value="expired">套餐已过期</option>
            <option value="expiring">7 日内到期</option>
          </Select>
        </div>
        <div className="w-32 shrink-0">
          <Select
            value={riskFilter}
            onChange={(event) => setRiskFilter(event.target.value as RiskFilter)}
            className="h-9 text-xs"
            aria-label="风险过滤"
          >
            <option value="all">全部风险</option>
            <option value="multiIp">多 IP(≥3)</option>
            <option value="multiDevice">多设备(≥2)</option>
          </Select>
        </div>
        <span className="text-xs text-muted-foreground">
          {filtered.length} / {accounts.length} 个账号
        </span>
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={refresh}
          disabled={refreshing}
        >
          <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} />
          刷新
        </Button>
      </div>

      {/* 账号表 */}
      <Card>
        <CardContent className="px-0 py-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>用户</TableHead>
                  <TableHead>套餐 / 有效期</TableHead>
                  <TableHead>免费额度</TableHead>
                  <TableHead>周期用量</TableHead>
                  <TableHead>倍率</TableHead>
                  <TableHead>密钥</TableHead>
                  <TableHead>7 日消耗</TableHead>
                  <TableHead>IP / 设备</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableEmpty colSpan={10}>没有匹配的账号</TableEmpty>
                ) : (
                  filtered.map((row) => (
                    <TableRow
                      key={row.userId}
                      className="cursor-pointer"
                      onClick={() => setSelectedId(row.userId)}
                    >
                      <TableCell>
                        <p className="text-xs font-medium text-foreground">
                          {row.displayName}
                          {row.isAdmin ? (
                            <Badge variant="violet" className="ml-1.5">
                              管理员
                            </Badge>
                          ) : null}
                          {row.paid ? (
                            <Badge variant="success" className="ml-1.5">
                              付费
                            </Badge>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {row.email}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <MemberPlanBadge planId={row.planId} size="sm" />
                          <PlanExpiry row={row} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          剩 {formatCredits(row.remainingCredits)}
                          <span className="text-muted-foreground/60">
                            {" "}
                            / {formatCredits(row.limitCredits)}
                          </span>
                        </span>
                        {row.paidLimit > 0 ? (
                          <p className="mt-0.5 text-[11px] tabular-nums font-medium text-emerald-600">
                            付费 剩 {formatCredits(row.paidRemaining)}
                            <span className="font-normal text-muted-foreground/70">
                              {" "}
                              / {formatCredits(row.paidLimit)}
                            </span>
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <WindowMini row={row} />
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "text-[11px] tabular-nums",
                            row.usageRate !== 1
                              ? "font-semibold text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {row.usageRate}×
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {row.keyCount} 把
                        </span>
                      </TableCell>
                      <TableCell>
                        <p className="text-[11px] font-medium tabular-nums text-foreground">
                          {formatCredits(row.cost7d)}
                        </p>
                        <p className="text-[10px] tabular-nums text-muted-foreground">
                          {row.calls7d} 次 ·{" "}
                          {row.tokens7d >= 1_000_000
                            ? `${(row.tokens7d / 1_000_000).toFixed(1)}M`
                            : `${Math.round(row.tokens7d / 1000)}K`}{" "}
                          tok
                        </p>
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "text-[11px] tabular-nums",
                            row.ipCount >= 3 || row.deviceCount >= 2
                              ? "font-semibold text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {row.ipCount} / {row.deviceCount}
                        </span>
                      </TableCell>
                      <TableCell>
                        {row.banned ? (
                          <Badge variant="danger">已封号</Badge>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            正常
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <ChevronRight className="size-4 text-muted-foreground/50" />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* 详情抽屉 */}
      <Sheet
        open={selectedId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
            setNewPassword(null);
          }
        }}
      >
        <SheetContent
          side="right"
          className="w-full overflow-y-auto sm:max-w-xl"
        >
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              {selectedRow?.displayName ?? "账号详情"}
              {selectedRow?.isAdmin ? (
                <Badge variant="violet">管理员</Badge>
              ) : null}
              {selectedRow?.paid ? (
                <Badge variant="success">付费</Badge>
              ) : null}
              {selectedRow?.banned ? (
                <Badge variant="danger">已封号</Badge>
              ) : null}
            </SheetTitle>
            <SheetDescription>
              {selectedRow?.email} · 注册于{" "}
              {selectedRow ? formatDate(selectedRow.createdAt) : "—"} · ID{" "}
              {selectedRow?.userId.slice(0, 8)}…
            </SheetDescription>
          </SheetHeader>

          {detailLoading || !detail || !selectedRow ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="space-y-5 px-4 pb-6">
              {/* 账号概览:套餐 + 有效期 / 额度 / 周期用量 / 倍率 */}
              <DrawerSection title="账号概览">
                <div className="overflow-hidden rounded-xl border border-border">
                  {/* 会员套餐 + 剩余天数 */}
                  <div className="flex items-center justify-between px-3 py-2.5">
                    <span className="text-xs text-muted-foreground">
                      会员套餐
                    </span>
                    <div className="flex items-center gap-1.5">
                      <MemberPlanBadge
                        planId={detail.account.planId}
                        size="sm"
                      />
                      <PlanExpiry row={detail.account} />
                    </div>
                  </div>
                  {/* 付费额度(充值余额) */}
                  <div className="flex items-center justify-between border-t border-border/60 px-3 py-2.5">
                    <span className="text-xs text-muted-foreground">
                      付费额度
                    </span>
                    <p className="tabular-nums text-foreground">
                      <span className="text-base font-bold">
                        {formatCredits(detail.account.paidRemaining)}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {" "}
                        / 充值 {formatCredits(detail.account.paidLimit)} · 已用{" "}
                        {formatCredits(detail.account.paidUsed)}
                      </span>
                    </p>
                  </div>
                  {/* 免费额度:剩余 / 上限 + 已消耗进度 */}
                  <div className="border-t border-border/60 px-3 py-2.5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-muted-foreground">
                        免费额度
                      </span>
                      <p className="tabular-nums text-foreground">
                        <span className="text-base font-bold">
                          {formatCredits(detail.account.remainingCredits)}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {" "}
                          / 上限 {formatCredits(detail.account.limitCredits)}
                        </span>
                      </p>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          quotaUsedPercent(detail.account) > 90
                            ? "bg-destructive"
                            : quotaUsedPercent(detail.account) > 70
                              ? "bg-warning"
                              : "bg-brand",
                        )}
                        style={{
                          width: `${quotaUsedPercent(detail.account)}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-[10px] tabular-nums text-muted-foreground">
                      已消耗 {formatCredits(detail.account.usedCredits)}(
                      {Math.round(quotaUsedPercent(detail.account))}%
                      )· 消耗倍率 {detail.account.usageRate}×
                    </p>
                  </div>
                  {/* 周期用量(套餐窗口) */}
                  <div className="flex items-center justify-between border-t border-border/60 px-3 py-2.5">
                    <span className="text-xs text-muted-foreground">
                      周期用量
                    </span>
                    <WindowMini row={detail.account} />
                  </div>
                </div>
              </DrawerSection>

              {/* 用量概览(近 7 日) */}
              <DrawerSection title="用量概览(近 7 日)">
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: "调用", value: String(detail.account.calls7d) },
                    {
                      label: "Token",
                      value:
                        detail.account.tokens7d >= 1_000_000
                          ? `${(detail.account.tokens7d / 1_000_000).toFixed(1)}M`
                          : `${Math.round(detail.account.tokens7d / 1000)}K`,
                    },
                    {
                      label: "消耗",
                      value: formatCredits(detail.account.cost7d),
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-lg border border-border px-3 py-2"
                    >
                      <p className="text-sm font-semibold tabular-nums text-foreground">
                        {item.value}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {item.label}
                      </p>
                    </div>
                  ))}
                </div>
              </DrawerSection>

              {/* 管理操作:标签列 + 控件列的设置面板排版 */}
              <DrawerSection title="管理操作">
                <div className="divide-y divide-border/60 rounded-xl border border-border">
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                    <span className="w-16 shrink-0 text-xs text-muted-foreground">
                      会员套餐
                    </span>
                    <PlanForm
                      key={selectedRow.userId}
                      row={selectedRow}
                      onDone={refresh}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                    <span className="w-16 shrink-0 text-xs text-muted-foreground">
                      额度上限
                    </span>
                    <QuotaForm
                      key={selectedRow.userId}
                      row={selectedRow}
                      onDone={refresh}
                    />
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      剩 {formatCredits(selectedRow.remainingCredits)} /{" "}
                      {formatCredits(selectedRow.limitCredits)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                    <span className="w-16 shrink-0 text-xs text-muted-foreground">
                      消耗倍率
                    </span>
                    <RateForm
                      key={selectedRow.userId}
                      row={selectedRow}
                      onDone={refresh}
                    />
                    <span className="text-[11px] text-muted-foreground">
                      平台价 × 倍率 = 实扣
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                    <span className="w-16 shrink-0 text-xs text-muted-foreground">
                      账号
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 px-2.5 text-xs"
                      onClick={() =>
                        setPending({
                          kind: "resetPassword",
                          userId: selectedRow.userId,
                          name: selectedRow.displayName,
                        })
                      }
                    >
                      重置密码
                    </Button>
                    {!selectedRow.isAdmin ? (
                      <Button
                        size="sm"
                        variant={selectedRow.paid ? "outline" : "default"}
                        className="h-8 px-2.5 text-xs"
                        title="付费账号不限速、不限并发,调用仍按额度正常扣费"
                        onClick={() =>
                          setPending({
                            kind: "setPaid",
                            userId: selectedRow.userId,
                            name: selectedRow.displayName,
                            paid: !selectedRow.paid,
                          })
                        }
                      >
                        {selectedRow.paid ? "取消付费标记" : "标记付费账号"}
                      </Button>
                    ) : null}
                    {!selectedRow.isAdmin ? (
                      selectedRow.banned ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 px-2.5 text-xs"
                          onClick={() =>
                            setPending({
                              kind: "unbanUser",
                              userId: selectedRow.userId,
                              name: selectedRow.displayName,
                            })
                          }
                        >
                          解封账号
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="destructive"
                          className="h-8 px-2.5 text-xs"
                          onClick={() =>
                            setPending({
                              kind: "banUser",
                              userId: selectedRow.userId,
                              name: selectedRow.displayName,
                            })
                          }
                        >
                          <Ban className="size-3" />
                          封号
                        </Button>
                      )
                    ) : null}
                  </div>
                </div>
                {selectedRow.banned && selectedRow.banReason ? (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    封禁原因:{selectedRow.banReason}
                  </p>
                ) : null}
                {newPassword ? (
                  <div className="mt-2 rounded-lg border border-warning/50 bg-warning/10 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">
                      新密码(仅显示这一次,请立即复制):
                    </p>
                    <p className="mt-0.5 select-all font-mono text-sm font-semibold text-foreground">
                      {newPassword}
                    </p>
                  </div>
                ) : null}
              </DrawerSection>

              {/* 风险摘要 */}
              <DrawerSection title="风险摘要">
                <div className="flex flex-wrap gap-1.5">
                  {detail.risk.maxAccountsOnIp >= 2 ? (
                    <Badge variant="warning">
                      同 IP 最多 {detail.risk.maxAccountsOnIp} 个账号
                    </Badge>
                  ) : null}
                  {detail.risk.maxAccountsOnDevice >= 2 ? (
                    <Badge variant="danger">
                      同设备最多 {detail.risk.maxAccountsOnDevice} 个账号
                    </Badge>
                  ) : null}
                  {detail.risk.hopping ? (
                    <Badge variant="warning">频繁更换 IP</Badge>
                  ) : null}
                  {detail.risk.maxAccountsOnIp < 2 &&
                  detail.risk.maxAccountsOnDevice < 2 &&
                  !detail.risk.hopping ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <ShieldCheck className="size-3.5" />
                      未见关联风险
                    </span>
                  ) : null}
                </div>
              </DrawerSection>

              {/* 密钥 */}
              <DrawerSection title={`API 密钥(${detail.keys.length})`}>
                {detail.keys.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">无密钥</p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.keys.map((key) => (
                      <div
                        key={key.keyId}
                        className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                            <KeyRound className="size-3 text-muted-foreground" />
                            {key.name || key.prefix}
                            {key.revoked ? (
                              <Badge variant="secondary">已吊销</Badge>
                            ) : null}
                          </p>
                          <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                            {key.prefix}… · 最近使用{" "}
                            {key.lastUsedAt ? formatDate(key.lastUsedAt) : "从未"}
                          </p>
                        </div>
                        <div className="text-right text-[10px] tabular-nums text-muted-foreground">
                          <p
                            className={cn(
                              key.ipCount >= 10 &&
                                "font-semibold text-destructive",
                            )}
                          >
                            {key.ipCount} 个 IP
                          </p>
                          <p>
                            {key.totalCalls} 次 · {formatCredits(key.totalCost)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>

              {/* 最近 IP */}
              <DrawerSection title={`最近 IP(${detail.account.ipCount} 个,显示前 10)`}>
                {detail.recentIps.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">暂无记录</p>
                ) : (
                  <div className="space-y-1">
                    {detail.recentIps.map((row) => (
                      <div
                        key={row.ip}
                        className="rounded-md border border-border/60 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 font-mono text-foreground">
                            <Globe className="size-3 text-muted-foreground" />
                            {row.ip}
                            {row.accountCount > 1 ? (
                              <Badge variant="warning">
                                {row.accountCount} 账号共用
                              </Badge>
                            ) : null}
                          </span>
                          <span className="tabular-nums text-muted-foreground">
                            {row.geo
                              ? [row.geo.country, row.geo.city]
                                  .filter((part) => part && part !== "—")
                                  .join("·")
                              : ""}{" "}
                            ×{row.calls} · {formatTime(row.lastSeen)}
                          </span>
                        </div>
                        {row.accountCount > 1 ? (
                          <LinkedAccountChips
                            accounts={row.accounts}
                            onSelect={setSelectedId}
                          />
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>

              {/* 设备指纹 */}
              <DrawerSection title={`设备指纹(${detail.devices.length})`}>
                {detail.devices.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">暂无记录</p>
                ) : (
                  <div className="space-y-1">
                    {detail.devices.map((device) => (
                      <div
                        key={device.fingerprint}
                        className="rounded-md border border-border/60 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 font-mono text-foreground">
                            <MonitorSmartphone className="size-3 text-muted-foreground" />
                            {device.fingerprint.slice(0, 12)}…
                            {device.flags.map((flag) => (
                              <Badge key={flag} variant="outline">
                                {flag}
                              </Badge>
                            ))}
                          </span>
                          <span
                            className={cn(
                              "tabular-nums",
                              device.accountCount >= 2
                                ? "font-semibold text-destructive"
                                : "text-muted-foreground",
                            )}
                          >
                            {device.accountCount} 个账号
                          </span>
                        </div>
                        <LinkedAccountChips
                          accounts={device.accounts}
                          onSelect={setSelectedId}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>

              {/* 最近调用 */}
              <DrawerSection title="最近调用(近 10 条)">
                {detail.recentCalls.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">暂无调用</p>
                ) : (
                  <div className="space-y-1">
                    {detail.recentCalls.map((call) => (
                      <div
                        key={`${call.ts}-${call.keyId}`}
                        className="flex items-center justify-between rounded-md border border-border/60 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <BucketTag call={call} />
                          <span className="truncate font-mono text-foreground">
                            {call.model}
                          </span>
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {call.totalTokens >= 1000
                            ? `${(call.totalTokens / 1000).toFixed(1)}K`
                            : call.totalTokens}{" "}
                          tok · {formatCredits(call.cost)} ·{" "}
                          {formatTime(call.ts)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={
          pending?.kind === "banUser"
            ? `封禁账号「${pending.name}」?`
            : pending?.kind === "unbanUser"
              ? `解封账号「${pending.name}」?`
              : pending?.kind === "resetPassword"
                ? `重置「${pending.name}」的密码?`
                : pending?.kind === "setPaid"
                  ? pending.paid
                    ? `标记「${pending.name}」为付费账号?`
                    : `取消「${pending.name}」的付费标记?`
                  : ""
        }
        description={
          pending?.kind === "banUser"
            ? "该账号将立即无法登录、现有会话失效、名下所有 API 密钥被拒绝。"
            : pending?.kind === "unbanUser"
              ? "该账号将恢复登录与 API 访问。"
              : pending?.kind === "resetPassword"
                ? "旧密码立即失效,新密码只显示一次,请复制后转交用户。"
                : pending?.kind === "setPaid"
                  ? pending.paid
                    ? "该账号立即解除限速/并发限制(豁免频率限制、IP 封禁与邮箱门禁),调用仍按额度正常扣费;封号依然生效。"
                    : "取消后恢复默认限制:每账号 120 次/分钟频率限制及风控门禁。"
                  : undefined
        }
        confirmText={
          pending?.kind === "banUser"
            ? "确认封号"
            : pending?.kind === "resetPassword"
              ? "确认重置"
              : "确认"
        }
        destructive={pending?.kind === "banUser"}
        loading={acting}
        onConfirm={runPending}
      />
    </div>
  );
}
