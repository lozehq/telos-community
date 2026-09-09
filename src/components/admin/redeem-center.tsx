"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Copy,
  Gift,
  Loader2,
  Ticket,
  Trash2,
  Undo2,
  Users,
} from "lucide-react";
import {
  CREDIT_TTL_PRESETS,
  UNLIMITED_DURATION_PRESETS,
  CODE_EXPIRY_PRESETS,
  REDEEM_KIND_LABELS,
  describeCode,
  describeRecord,
  formatCodeForDisplay,
  formatDurationSeconds,
  type RedemptionCode,
  type RedemptionRecord,
  type RedeemRewardKind,
} from "@/lib/redemption-defs";
import { MEMBER_PLANS } from "@/lib/member-plan-defs";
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
import { ConfirmDialog } from "@/components/admin/confirm-dialog";

type CodeView = RedemptionCode & { redeemedCount: number; expired: boolean };

type Stats = {
  totalCodes: number;
  activeCodes: number;
  totalRedemptions: number;
  activeRecords: number;
  revokedRecords: number;
  creditsOutstanding: number;
};

function formatTime(ts: number | null | undefined): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** 码状态徽标:生效中 / 已停用 / 已过期 / 已兑完。 */
function CodeStatusBadge({ code }: { code: CodeView }) {
  if (code.status === "disabled") return <Badge variant="danger">已停用</Badge>;
  if (code.expired) return <Badge variant="warning">已过期</Badge>;
  if (code.maxRedemptions > 0 && code.redeemedCount >= code.maxRedemptions) {
    return <Badge variant="secondary">已兑完</Badge>;
  }
  return <Badge variant="success">生效中</Badge>;
}

function RecordStatusBadge({
  record,
  now,
}: {
  record: RedemptionRecord;
  now: number;
}) {
  if (record.status === "revoked") return <Badge variant="danger">已撤销</Badge>;
  if (
    record.kind === "credits" &&
    record.creditExpiresAt &&
    record.creditExpiresAt <= now
  ) {
    return <Badge variant="secondary">额度已过期</Badge>;
  }
  if (
    record.kind === "unlimited" &&
    record.unlimitedUntil &&
    record.unlimitedUntil <= now
  ) {
    return <Badge variant="secondary">体验已结束</Badge>;
  }
  return <Badge variant="success">生效中</Badge>;
}

/* ---------------- 创建表单 ---------------- */

function CreateCodeForm({ onCreated }: { onCreated: () => void }) {
  const [kind, setKind] = useState<RedeemRewardKind>("credits");
  const [credits, setCredits] = useState("10");
  const [creditTtl, setCreditTtl] = useState("0");
  const [creditCategory, setCreditCategory] = useState<"free" | "paid">("free");
  const [planId, setPlanId] = useState("charity");
  const [planDays, setPlanDays] = useState("30");
  const [unlimitedSeconds, setUnlimitedSeconds] = useState("3600");
  const [maxRedemptions, setMaxRedemptions] = useState("1");
  const [perUserLimit, setPerUserLimit] = useState("1");
  const [codeTtl, setCodeTtl] = useState("0");
  const [count, setCount] = useState("1");
  const [prefix, setPrefix] = useState("TELOS");
  const [exactCode, setExactCode] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<string[]>([]);

  async function submit() {
    setSubmitting(true);
    setCreated([]);
    try {
      const response = await fetch("/api/admin/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          credits: Number(credits) || 0,
          creditTtlSeconds: Number(creditTtl) || null,
          creditCategory,
          planId,
          planDays: Number(planDays) || null,
          unlimitedSeconds: Number(unlimitedSeconds) || 0,
          maxRedemptions: Number(maxRedemptions) || 0,
          perUserLimit: Number(perUserLimit) || 1,
          codeTtlSeconds: Number(codeTtl) || null,
          count: Number(count) || 1,
          prefix: prefix.trim() || undefined,
          exactCode: exactCode.trim() || undefined,
          note: note.trim(),
        }),
      });
      const data = (await response.json()) as {
        codes?: RedemptionCode[];
        error?: string;
      };
      if (response.ok && data.codes) {
        toast.success(`已生成 ${data.codes.length} 个兑换码`);
        setCreated(data.codes.map((code) => code.code));
        onCreated();
      } else {
        toast.error(data.error ?? "创建失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(
        created.map(formatCodeForDisplay).join("\n"),
      );
      toast.success("已复制全部兑换码");
    } catch {
      toast.error("复制失败,请手动选择复制");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex items-center gap-1.5">
            <Gift className="size-4" /> 生成兑换码
          </span>
        </CardTitle>
        <CardDescription>
          三种玩法:限时额度(如 1 分钟/1 小时过期的闪兑)、会员套餐、无限额度体验卡
          —— 适合运营活动。批量生成时所有码共享同一配置。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* 类型切换 */}
        <div className="flex flex-wrap gap-2">
          {(Object.keys(REDEEM_KIND_LABELS) as RedeemRewardKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                kind === k
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {REDEEM_KIND_LABELS[k]}
            </button>
          ))}
        </div>

        {/* 奖励配置(随类型变化) */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {kind === "credits" ? (
            <>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">额度类型</span>
                <Select
                  value={creditCategory}
                  onChange={(e) =>
                    setCreditCategory(
                      e.target.value === "paid" ? "paid" : "free",
                    )
                  }
                  className="h-9"
                >
                  <option value="free">免费额度</option>
                  <option value="paid">付费额度（充值）</option>
                </Select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">额度数量</span>
                <Input
                  type="number"
                  min={1}
                  value={credits}
                  onChange={(e) => setCredits(e.target.value)}
                  className="h-9"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">
                  额度有效期(到期未用完自动失效)
                </span>
                <Select
                  value={creditTtl}
                  onChange={(e) => setCreditTtl(e.target.value)}
                  className="h-9"
                >
                  {CREDIT_TTL_PRESETS.map((preset) => (
                    <option key={preset.value} value={preset.value}>
                      {preset.label}
                    </option>
                  ))}
                </Select>
              </label>
            </>
          ) : null}
          {kind === "plan" ? (
            <>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">会员套餐</span>
                <Select
                  value={planId}
                  onChange={(e) => setPlanId(e.target.value)}
                  className="h-9"
                >
                  {MEMBER_PLANS.filter((plan) => plan.id !== "free").map(
                    (plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.label}({plan.labelZh})
                      </option>
                    ),
                  )}
                </Select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">会员时长</span>
                <Select
                  value={planDays}
                  onChange={(e) => setPlanDays(e.target.value)}
                  className="h-9"
                >
                  <option value="0">永久</option>
                  <option value="1">1 天</option>
                  <option value="7">7 天</option>
                  <option value="30">30 天</option>
                  <option value="90">90 天</option>
                  <option value="365">365 天</option>
                </Select>
              </label>
            </>
          ) : null}
          {kind === "unlimited" ? (
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">
                无限额度体验时长(多次兑换自动顺延)
              </span>
              <Select
                value={unlimitedSeconds}
                onChange={(e) => setUnlimitedSeconds(e.target.value)}
                className="h-9"
              >
                {UNLIMITED_DURATION_PRESETS.map((preset) => (
                  <option key={preset.value} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}

          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              总兑换次数(0 = 不限)
            </span>
            <Input
              type="number"
              min={0}
              value={maxRedemptions}
              onChange={(e) => setMaxRedemptions(e.target.value)}
              className="h-9"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">每用户限兑次数</span>
            <Input
              type="number"
              min={1}
              max={100}
              value={perUserLimit}
              onChange={(e) => setPerUserLimit(e.target.value)}
              className="h-9"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">兑换码有效期</span>
            <Select
              value={codeTtl}
              onChange={(e) => setCodeTtl(e.target.value)}
              className="h-9"
            >
              {CODE_EXPIRY_PRESETS.map((preset) => (
                <option key={preset.value} value={preset.value}>
                  {preset.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              生成数量(1-200)
            </span>
            <Input
              type="number"
              min={1}
              max={200}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              className="h-9"
              disabled={Boolean(exactCode.trim())}
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">码前缀</span>
            <Input
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              className="h-9"
              maxLength={12}
              disabled={Boolean(exactCode.trim())}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              自定义完整码(可选,如 NEWYEAR2026)
            </span>
            <Input
              value={exactCode}
              onChange={(e) => setExactCode(e.target.value)}
              className="h-9"
              maxLength={32}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-muted-foreground">
              备注(活动名称,仅后台可见)
            </span>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="h-9"
              maxLength={100}
              placeholder="如:国庆闪兑活动"
            />
          </label>
        </div>

        <div className="flex items-center gap-3">
          <Button onClick={submit} disabled={submitting} className="h-9">
            {submitting ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" />
            ) : (
              <Ticket className="mr-1.5 size-4" />
            )}
            生成兑换码
          </Button>
          {created.length > 0 ? (
            <Button variant="outline" onClick={copyAll} className="h-9">
              <Copy className="mr-1.5 size-3.5" /> 复制全部
            </Button>
          ) : null}
        </div>

        {created.length > 0 ? (
          <div className="rounded-lg border border-border bg-secondary/40 p-3">
            <p className="mb-2 text-xs text-muted-foreground">
              已生成 {created.length} 个码(点击单个复制):
            </p>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {created.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(formatCodeForDisplay(code))
                      .then(() => toast.success("已复制"));
                  }}
                  className="rounded-md border border-border bg-card px-2 py-1 font-mono text-[11px] tabular-nums text-foreground transition-colors hover:bg-muted"
                >
                  {formatCodeForDisplay(code)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/* ---------------- 主组件 ---------------- */

export function RedeemCenter() {
  const [codes, setCodes] = useState<CodeView[] | null>(null);
  const [records, setRecords] = useState<RedemptionRecord[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [recordCodeFilter, setRecordCodeFilter] = useState<string | null>(null);
  const [recordQuery, setRecordQuery] = useState("");
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<RedemptionRecord | null>(null);
  const [revokeMode, setRevokeMode] = useState<"unused" | "full">("unused");
  const [revoking, setRevoking] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CodeView | null>(null);
  const [deleting, setDeleting] = useState(false);
  // 渲染期不调 Date.now():每次数据加载后刷新一次"现在"。
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/redeem", { cache: "no-store" });
      if (!response.ok) {
        setCodes([]);
        return;
      }
      const data = (await response.json()) as {
        codes: CodeView[];
        records: RedemptionRecord[];
        stats: Stats;
      };
      setNow(Date.now());
      setCodes(data.codes);
      setRecords(data.records);
      setStats(data.stats);
    } catch {
      setCodes([]);
    }
  }, []);

  useEffect(() => {
    // 包一层 async,保证 setState 只发生在 await 之后(lint-clean)。
    const run = async () => {
      await load();
    };
    void run();
  }, [load]);

  async function toggleCode(code: CodeView) {
    setBusyCode(code.code);
    try {
      const next = code.status === "active" ? "disabled" : "active";
      const response = await fetch(`/api/admin/redeem/${code.code}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (response.ok) {
        toast.success(next === "disabled" ? "已停用" : "已恢复启用");
        await load();
      } else {
        toast.error("操作失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setBusyCode(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/admin/redeem/${deleteTarget.code}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (response.ok) {
        toast.success("已删除");
        setDeleteTarget(null);
        await load();
      } else {
        toast.error(data.error ?? "删除失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setDeleting(false);
    }
  }

  async function confirmRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      const response = await fetch("/api/admin/redeem/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recordId: revokeTarget.id,
          mode: revokeMode,
        }),
      });
      const data = (await response.json()) as {
        detail?: string;
        error?: string;
      };
      if (response.ok) {
        toast.success(data.detail ?? "已撤销");
        setRevokeTarget(null);
        await load();
      } else {
        toast.error(data.error ?? "撤销失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setRevoking(false);
    }
  }

  const filteredRecords = useMemo(() => {
    let list = records;
    if (recordCodeFilter) {
      list = list.filter((record) => record.code === recordCodeFilter);
    }
    const q = recordQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (record) =>
          record.userEmail.toLowerCase().includes(q) ||
          record.userDisplayName.toLowerCase().includes(q) ||
          record.code.toLowerCase().includes(q),
      );
    }
    return list;
  }, [records, recordCodeFilter, recordQuery]);

  return (
    <div className="space-y-6">
      {/* 统计条 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {[
          { label: "兑换码总数", value: stats?.totalCodes ?? "—" },
          { label: "生效中的码", value: stats?.activeCodes ?? "—" },
          { label: "累计兑换", value: stats?.totalRedemptions ?? "—" },
          { label: "生效记录", value: stats?.activeRecords ?? "—" },
          { label: "已撤销", value: stats?.revokedRecords ?? "—" },
          {
            label: "发放额度总量",
            value:
              stats === null ? "—" : formatCredits(stats.creditsOutstanding),
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-border bg-card px-4 py-3"
          >
            <p className="text-[11px] text-muted-foreground">{item.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      <CreateCodeForm onCreated={load} />

      {/* 兑换码列表 */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span className="inline-flex items-center gap-1.5">
              <Ticket className="size-4" /> 兑换码管理
            </span>
          </CardTitle>
          <CardDescription>
            点击码复制;「记录」筛选该码的兑换人;停用后用户立即无法兑换,已有兑换不受影响。
          </CardDescription>
        </CardHeader>
        <CardContent>
          {codes === null ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> 加载中…
            </div>
          ) : (
            <div className="rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>兑换码</TableHead>
                    <TableHead>类型 / 内容</TableHead>
                    <TableHead>已兑 / 上限</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>码有效期</TableHead>
                    <TableHead>备注</TableHead>
                    <TableHead>创建</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {codes.length === 0 ? (
                    <TableEmpty colSpan={8}>还没有兑换码,先在上方生成</TableEmpty>
                  ) : (
                    codes.map((code) => (
                      <TableRow key={code.code}>
                        <TableCell>
                          <button
                            type="button"
                            title="点击复制"
                            onClick={() => {
                              void navigator.clipboard
                                .writeText(formatCodeForDisplay(code.code))
                                .then(() => toast.success("已复制"));
                            }}
                            className="font-mono text-[11px] tabular-nums text-foreground hover:text-brand"
                          >
                            {formatCodeForDisplay(code.code)}
                          </button>
                          {code.batchId ? (
                            <p className="text-[10px] text-muted-foreground">
                              批次 {code.batchId}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <p className="text-xs text-foreground">
                            {REDEEM_KIND_LABELS[code.kind]}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {describeCode(code)}
                          </p>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs tabular-nums">
                            {code.redeemedCount} /{" "}
                            {code.maxRedemptions === 0
                              ? "不限"
                              : code.maxRedemptions}
                          </span>
                          <p className="text-[10px] text-muted-foreground">
                            每人限 {code.perUserLimit} 次
                          </p>
                        </TableCell>
                        <TableCell>
                          <CodeStatusBadge code={code} />
                        </TableCell>
                        <TableCell>
                          <span className="text-[11px] text-muted-foreground">
                            {code.expiresAt ? formatTime(code.expiresAt) : "永久"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="text-[11px] text-muted-foreground">
                            {code.note || "—"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="text-[11px] text-muted-foreground">
                            {formatTime(code.createdAt)}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => {
                                setRecordCodeFilter(code.code);
                                setRecordQuery("");
                              }}
                            >
                              <Users className="mr-1 size-3" /> 记录
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              disabled={busyCode === code.code}
                              onClick={() => toggleCode(code)}
                            >
                              {code.status === "active" ? "停用" : "启用"}
                            </Button>
                            {code.redeemedCount === 0 ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[11px] text-destructive hover:text-destructive"
                                onClick={() => setDeleteTarget(code)}
                              >
                                <Trash2 className="size-3" />
                              </Button>
                            ) : null}
                          </div>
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

      {/* 兑换记录 */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-4" /> 兑换记录
              {recordCodeFilter ? (
                <Badge variant="secondary" className="font-mono">
                  {formatCodeForDisplay(recordCodeFilter)}
                </Badge>
              ) : null}
            </span>
          </CardTitle>
          <CardDescription>
            谁兑换了哪个码、什么时候、从哪个 IP。撤销额度可选「只收未用」或「全额追回」。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-3 flex items-center gap-2">
            <Input
              value={recordQuery}
              onChange={(e) => setRecordQuery(e.target.value)}
              placeholder="搜索用户 / 邮箱 / 兑换码"
              className="h-9 max-w-sm"
            />
            {recordCodeFilter ? (
              <Button
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => setRecordCodeFilter(null)}
              >
                清除码筛选
              </Button>
            ) : null}
          </div>
          <div className="rounded-md border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>用户</TableHead>
                  <TableHead>兑换码</TableHead>
                  <TableHead>内容</TableHead>
                  <TableHead>时间</TableHead>
                  <TableHead>IP</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRecords.length === 0 ? (
                  <TableEmpty colSpan={7}>暂无兑换记录</TableEmpty>
                ) : (
                  filteredRecords.map((record) => (
                    <TableRow key={record.id}>
                      <TableCell>
                        <p className="text-xs font-medium text-foreground">
                          {record.userDisplayName}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {record.userEmail}
                        </p>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-[11px] tabular-nums">
                          {formatCodeForDisplay(record.code)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <p className="text-xs text-foreground">
                          {describeRecord(record)}
                        </p>
                        {record.kind === "credits" && record.creditExpiresAt ? (
                          <p className="text-[10px] text-muted-foreground">
                            {record.creditExpiresAt > now
                              ? `剩 ${formatDurationSeconds(
                                  Math.ceil(
                                    (record.creditExpiresAt - now) / 1000,
                                  ),
                                )}到期`
                              : "已过期"}
                          </p>
                        ) : null}
                        {record.kind === "unlimited" && record.unlimitedUntil ? (
                          <p className="text-[10px] text-muted-foreground">
                            {record.unlimitedUntil > now
                              ? `${formatTime(record.unlimitedUntil)} 截止`
                              : "已结束"}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <span className="text-[11px] text-muted-foreground">
                          {formatTime(record.redeemedAt)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {record.ip}
                        </span>
                      </TableCell>
                      <TableCell>
                        <RecordStatusBadge record={record} now={now} />
                        {record.status === "revoked" && record.revokeNote ? (
                          <p
                            className="mt-0.5 max-w-48 truncate text-[10px] text-muted-foreground"
                            title={record.revokeNote}
                          >
                            {record.revokeNote}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {record.status === "active" ? (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-[11px] text-destructive hover:text-destructive"
                            onClick={() => {
                              setRevokeMode("unused");
                              setRevokeTarget(record);
                            }}
                          >
                            <Undo2 className="mr-1 size-3" /> 撤销
                          </Button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* 撤销确认 */}
      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        title="撤销这笔兑换?"
        description={
          revokeTarget ? (
            <span className="block space-y-2">
              <span className="block">
                {revokeTarget.userDisplayName}({revokeTarget.userEmail}) 通过{" "}
                {formatCodeForDisplay(revokeTarget.code)} 获得的「
                {describeRecord(revokeTarget)}」将被撤销。
              </span>
              {revokeTarget.kind === "credits" ? (
                <span className="block space-y-1">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="radio"
                      checked={revokeMode === "unused"}
                      onChange={() => setRevokeMode("unused")}
                    />
                    只收回未消耗部分(已消耗的不追究)
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="radio"
                      checked={revokeMode === "full"}
                      onChange={() => setRevokeMode("full")}
                    />
                    全额追回(已消耗部分转为欠费,用于明确滥用)
                  </label>
                </span>
              ) : null}
              {revokeTarget.kind === "plan" ? (
                <span className="block text-xs text-muted-foreground">
                  若用户当前套餐仍是该码发放的套餐,将自动恢复为兑换前的套餐。
                </span>
              ) : null}
            </span>
          ) : undefined
        }
        confirmText="确认撤销"
        destructive
        loading={revoking}
        onConfirm={confirmRevoke}
      />

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="删除这个兑换码?"
        description={
          deleteTarget
            ? `即将删除 ${formatCodeForDisplay(deleteTarget.code)}(${
                deleteTarget.note || "无备注"
              })。只有从未被兑换的码才能删除;有记录的码请停用。`
            : undefined
        }
        confirmText="确认删除"
        destructive
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

