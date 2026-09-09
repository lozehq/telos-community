"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2, Users } from "lucide-react";
import { MemberPlanBadge } from "@/components/member-plan-badge";
import {
  MEMBER_PLANS,
  type MemberPlanId,
} from "@/lib/member-plan-defs";
import { formatCredits } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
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

type PlanWindow = { used: number; limit: number | null };

type AccountRow = {
  userId: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  banned: boolean;
  planId: string;
  planExpiresAt: number | null;
  planDaysRemaining: number | null;
  planExpired: boolean;
  quota: { limitCredits: number; usedCredits: number; remainingCredits: number };
  windows: { h5: PlanWindow; week: PlanWindow; month: PlanWindow };
};

/** 有效期徽标:剩 N 天(≤3 天红/≤7 天黄) / 永久 / 已过期。 */
function PlanExpiry({ account }: { account: AccountRow }) {
  if (account.planExpired) {
    return <Badge variant="danger">已过期</Badge>;
  }
  if (account.planId === "free") {
    return <span className="text-[11px] text-muted-foreground">—</span>;
  }
  if (account.planDaysRemaining === null) {
    return <span className="text-[11px] text-muted-foreground">永久</span>;
  }
  const days = account.planDaysRemaining;
  return (
    <Badge variant={days <= 3 ? "danger" : days <= 7 ? "warning" : "secondary"}>
      剩 {days} 天
    </Badge>
  );
}

/** 套餐 + 有效期 分配器(改动任一项即保存)。 */
function PlanAssigner({
  account,
  saving,
  onAssign,
}: {
  account: AccountRow;
  saving: boolean;
  onAssign: (
    userId: string,
    planId: string,
    durationDays: number | null | "keep",
  ) => void;
}) {
  // 已有生效套餐的账号默认"保持现状":只换档位绝不动原有效期
  // (旧行为本地默认"永久",会静默覆盖原到期日)。Free/已过期默认"永久"。
  const [days, setDays] = useState(
    account.planId !== "free" && !account.planExpired ? "keep" : "0",
  );
  return (
    <div className="flex items-center gap-1.5">
      <div className="w-28 shrink-0">
        <Select
          value={account.planId}
          onChange={(event) =>
            onAssign(
              account.userId,
              event.target.value,
              days === "keep" ? "keep" : Number(days) || null,
            )
          }
          disabled={saving}
          className="h-8 text-xs"
          aria-label="分配套餐"
        >
          {MEMBER_PLANS.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.label}
            </option>
          ))}
        </Select>
      </div>
      <div className="w-24 shrink-0">
        <Select
          value={days}
          onChange={(event) => {
            const value = event.target.value;
            setDays(value);
            onAssign(
              account.userId,
              account.planId,
              value === "keep" ? "keep" : Number(value) || null,
            );
          }}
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
    </div>
  );
}

function formatWindowLimit(limit: number | null): string {
  return limit === null ? "不限" : formatCredits(limit);
}

function WindowUsage({ label, window }: { label: string; window: PlanWindow }) {
  if (window.limit === null) return null;
  const percent =
    window.limit > 0 ? Math.min(100, (window.used / window.limit) * 100) : 0;
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>{label}</span>
        <span className="tabular-nums">已用 {Math.round(percent)}%</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-secondary">
        <div
          className={cn("h-full", percent > 90 ? "bg-destructive" : "bg-brand")}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export function MemberPlanManager() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<AccountRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  async function load() {
    try {
      const response = await fetch("/api/admin/member-plan", {
        cache: "no-store",
      });
      if (response.ok) {
        const data = (await response.json()) as { accounts: AccountRow[] };
        setAccounts(data.accounts);
      } else {
        setAccounts([]);
      }
    } catch {
      setAccounts([]);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function changePlan(
    userId: string,
    planId: string,
    durationDays: number | null | "keep",
  ) {
    setSavingUserId(userId);
    try {
      // "keep" = 请求体不携带 durationDays,服务端保持原有效期不动。
      const response = await fetch("/api/admin/member-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          durationDays === "keep"
            ? { userId, planId }
            : { userId, planId, durationDays },
        ),
      });
      if (response.ok) {
        toast.success(
          durationDays === "keep"
            ? "已更新会员套餐(有效期保持不变)"
            : durationDays
              ? `已更新会员套餐(有效期 ${durationDays} 天)`
              : "已更新会员套餐(永久)",
        );
        await load();
        router.refresh();
      } else {
        toast.error("设置失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setSavingUserId(null);
    }
  }

  const q = query.trim().toLowerCase();
  const filtered =
    accounts === null
      ? null
      : q
        ? accounts.filter(
            (account) =>
              account.email.toLowerCase().includes(q) ||
              account.displayName.toLowerCase().includes(q),
          )
        : accounts;

  const countByPlan = (planId: string) =>
    (accounts ?? []).filter((a) => a.planId === planId).length;

  return (
    <div className="space-y-6">
      {/* 套餐档位卡片(pricing page 风格) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {MEMBER_PLANS.map((plan) => {
          const count = countByPlan(plan.id);
          const isPopular = plan.id === "standard";
          return (
            <div
              key={plan.id}
              className={cn(
                "relative overflow-hidden rounded-2xl border bg-card p-5 transition-shadow",
                isPopular
                  ? "border-info/50 shadow-lg shadow-info/10"
                  : "border-border hover:shadow-md",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <MemberPlanBadge planId={plan.id} size="md" />
                {isPopular ? (
                  <span className="rounded-full bg-info px-2 py-0.5 text-[10px] font-semibold text-info-foreground">
                    最受欢迎
                  </span>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    {count} 个账号
                  </span>
                )}
              </div>
              <div className="mt-4">
                <p className="text-lg font-bold tracking-tight text-foreground">
                  {plan.label}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {plan.labelZh}
                  </span>
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {plan.description}
                </p>
              </div>
              <div className="mt-4 space-y-1.5 border-t border-border pt-4">
                {plan.perks.map((perk) => (
                  <div
                    key={perk}
                    className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
                  >
                    <Check className="size-3 shrink-0 text-brand" />
                    {perk}
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-1 border-t border-border pt-3 text-[11px] text-muted-foreground">
                <div className="flex justify-between">
                  <span>5小时</span>
                  <span className="tabular-nums">
                    {formatWindowLimit(plan.h5 ?? null)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>每周</span>
                  <span className="tabular-nums">
                    {formatWindowLimit(plan.week ?? null)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>每月</span>
                  <span className="tabular-nums">
                    {formatWindowLimit(plan.month ?? null)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 账号分配表 */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-4" /> 账号 Coding Plan 分配
            </span>
          </CardTitle>
          <CardDescription>
            给每个账号分配 Coding Plan 档位。该账号下所有 API 密钥共享套餐的
            5小时/每周/每月 周期限额,超限即拒,到点自动重置。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-3">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索用户 / 邮箱"
              className="h-9 max-w-sm"
            />
          </div>
          {filtered === null ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> 加载中…
            </div>
          ) : (
            <div className="rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>用户</TableHead>
                    <TableHead>当前套餐</TableHead>
                    <TableHead>有效期</TableHead>
                    <TableHead>免费额度</TableHead>
                    <TableHead>本周期用量</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>分配套餐 / 时长</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length === 0 ? (
                    <TableEmpty colSpan={7}>暂无账号</TableEmpty>
                  ) : (
                    filtered.map((account) => (
                      <TableRow key={account.userId}>
                        <TableCell>
                          <p className="text-xs font-medium text-foreground">
                            {account.displayName}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {account.email}
                          </p>
                        </TableCell>
                        <TableCell>
                          <MemberPlanBadge planId={account.planId} size="sm" />
                        </TableCell>
                        <TableCell>
                          <PlanExpiry account={account} />
                        </TableCell>
                        <TableCell>
                          <span className="text-[11px] tabular-nums text-muted-foreground">
                            剩 {formatCredits(account.quota.remainingCredits)}
                            <span className="text-muted-foreground/60">
                              {" "}
                              / {formatCredits(account.quota.limitCredits)}
                            </span>
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="w-44 space-y-1.5">
                            <WindowUsage label="5小时" window={account.windows.h5} />
                            <WindowUsage label="本周" window={account.windows.week} />
                            <WindowUsage label="本月" window={account.windows.month} />
                          </div>
                        </TableCell>
                        <TableCell>
                          {account.banned ? (
                            <Badge variant="danger">已封号</Badge>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              正常
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {/* key 含套餐与到期信息:保存后数据刷新即重置该行
                              选择器,"保持现状"默认值始终跟随最新分配 */}
                          <PlanAssigner
                            key={`${account.userId}:${account.planId}:${account.planExpiresAt ?? "perm"}`}
                            account={account}
                            saving={savingUserId === account.userId}
                            onAssign={changePlan}
                          />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
