"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ShieldBan,
  ShieldCheck,
  ChevronDown,
  Loader2,
  Globe,
  Save,
  ArrowRight,
  UserCog,
} from "lucide-react";
import type { KeyAccessOverview, KeyAccessRow } from "@/lib/admin";
import type { KeyIpDetailRow } from "@/lib/admin";
import { formatCredits } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function formatTime(value: string | number | null): string {
  if (!value) return "—";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  return date.toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
}

export function KeyAccessView({ overview }: { overview: KeyAccessOverview }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          密钥与 IP 管理
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          查看每个账号的额度与密钥数量、每把密钥背后有多少个 IP 在用，并按 IP
          封禁/放行。
        </p>
      </div>

      <Link href="/admin/accounts" className="group block">
        <Card className="transition-shadow hover:shadow-md">
          <CardContent className="flex items-center gap-3 px-4 py-3">
            <UserCog className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                需要按账号管理(套餐/有效期/倍率/封号)?
              </p>
              <p className="text-[11px] text-muted-foreground">
                前往「账号中心」—— 一个账号的全部信息与操作都在那里
              </p>
            </div>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
          </CardContent>
        </Card>
      </Link>

      <Tabs defaultValue="keys">
        <TabsList>
          <TabsTrigger value="keys">
            密钥 ({overview.keys.length})
          </TabsTrigger>
          <TabsTrigger value="bans">
            IP 封禁 ({overview.bannedIps.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="keys">
          <KeysTab keys={overview.keys} />
        </TabsContent>
        <TabsContent value="bans">
          <BansTab bannedIps={overview.bannedIps} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ---------------- 密钥列表(可展开看 IP 明细) ---------------- */

function KeysTab({ keys }: { keys: KeyAccessRow[] }) {
  const [query, setQuery] = useState("");
  const [leakOnly, setLeakOnly] = useState(false);
  const [expandedKeyId, setExpandedKeyId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const filtered = keys.filter((key) => {
    if (leakOnly && key.ipCount < 10) return false;
    if (!q) return true;
    return (
      key.keyPrefix.toLowerCase().includes(q) ||
      key.name.toLowerCase().includes(q) ||
      key.ownerEmail.toLowerCase().includes(q) ||
      key.ownerDisplayName.toLowerCase().includes(q)
    );
  });
  const leakCount = keys.filter((key) => key.ipCount >= 10).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>API 密钥</CardTitle>
        <CardDescription>
          点「IP 数」徽章展开该密钥正在被哪些 IP 使用。按消耗降序。IP 数 ≥10
          自动标记疑似泄露。
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索密钥前缀 / 名称 / 用户 / 邮箱"
            className="h-9 max-w-sm"
          />
          <Button
            variant={leakOnly ? "destructive" : "outline"}
            size="sm"
            onClick={() => setLeakOnly((value) => !value)}
          >
            只看疑似泄露{leakCount > 0 ? ` (${leakCount})` : ""}
          </Button>
        </div>
        <div className="rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>密钥 / 名称</TableHead>
                <TableHead>归属用户</TableHead>
                <TableHead>在用 IP</TableHead>
                <TableHead>调用</TableHead>
                <TableHead>消耗</TableHead>
                <TableHead>最近使用</TableHead>
                <TableHead>状态</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableEmpty colSpan={7}>暂无密钥</TableEmpty>
              ) : (
                filtered.map((key) => (
                  <KeyRow
                    key={key.keyId}
                    row={key}
                    expanded={expandedKeyId === key.keyId}
                    onToggle={() =>
                      setExpandedKeyId(
                        expandedKeyId === key.keyId ? null : key.keyId,
                      )
                    }
                  />
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function KeyRow({
  row,
  expanded,
  onToggle,
}: {
  row: KeyAccessRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <TableRow>
        <TableCell>
          <p className="font-mono text-xs text-foreground">{row.keyPrefix}…</p>
          <p className="text-[11px] text-muted-foreground">{row.name}</p>
        </TableCell>
        <TableCell>
          <p className="text-xs text-foreground">{row.ownerDisplayName}</p>
          <p className="text-[11px] text-muted-foreground">{row.ownerEmail}</p>
        </TableCell>
        <TableCell>
          <span className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggle}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors",
                row.ipCount >= 10
                  ? "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/20"
                  : row.ipCount >= 5
                    ? "border-warning/40 bg-warning/10 text-warning hover:bg-warning/20"
                    : row.ipCount > 0
                      ? "border-info/40 bg-info/10 text-info hover:bg-info/20"
                      : "border-border text-muted-foreground",
              )}
            >
              <Globe className="size-3" />
              {row.ipCount} 个 IP
              <ChevronDown
                className={cn(
                  "size-3 transition-transform",
                  expanded && "rotate-180",
                )}
              />
            </button>
            {row.ipCount >= 10 ? (
              <Badge variant="danger">疑似泄露</Badge>
            ) : null}
          </span>
        </TableCell>
        <TableCell className="tabular-nums text-xs">
          {formatNumber(row.totalCalls)}
        </TableCell>
        <TableCell className="tabular-nums text-xs">
          {formatCredits(row.totalCost)}
        </TableCell>
        <TableCell className="text-[11px] text-muted-foreground">
          {formatTime(row.lastUsedAt)}
        </TableCell>
        <TableCell>
          {row.revoked ? (
            <Badge variant="danger">已吊销</Badge>
          ) : (
            <Badge variant="success">正常</Badge>
          )}
        </TableCell>
      </TableRow>
      {expanded ? (
        <TableRow>
          <TableCell colSpan={7} className="bg-secondary/40 p-0">
            <KeyIpDetail keyId={row.keyId} />
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}

function KeyIpDetail({ keyId }: { keyId: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<KeyIpDetailRow[] | null>(null);
  const [banning, setBanning] = useState<string | null>(null);
  const [keyRate, setKeyRate] = useState("");
  const [savingRate, setSavingRate] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/admin/usage-rate?keyId=${keyId}`);
        if (response.ok) {
          const data = (await response.json()) as { rate: number | null };
          if (!cancelled && data.rate !== null) setKeyRate(String(data.rate));
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [keyId]);

  async function saveKeyRate(clear = false) {
    setSavingRate(true);
    try {
      const response = await fetch("/api/admin/usage-rate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keyId,
          rate: clear ? null : Number(keyRate),
        }),
      });
      if (response.ok) {
        toast.success(clear ? "已清除 key 倍率(跟随账号)" : "已更新 key 倍率");
        if (clear) setKeyRate("");
        router.refresh();
      } else {
        toast.error("保存失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setSavingRate(false);
    }
  }

  useEffect(() => {
    // Load on mount (only rendered when the row is expanded).
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/admin/key-access?keyId=${keyId}`);
        if (response.ok) {
          const data = (await response.json()) as { ips: KeyIpDetailRow[] };
          if (!cancelled) setRows(data.ips);
        } else if (!cancelled) {
          setRows([]);
        }
      } catch {
        if (!cancelled) setRows([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [keyId]);

  async function ban(ip: string) {
    setBanning(ip);
    try {
      const response = await fetch("/api/admin/key-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ban", ip, keyId }),
      });
      if (response.ok) {
        toast.success(`已封禁 ${ip}(仅此密钥)`);
        router.refresh();
      } else {
        toast.error("封禁失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setBanning(null);
    }
  }

  if (rows === null) {
    return (
      <div className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> 加载 IP 明细…
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="px-4 py-4 text-xs text-muted-foreground">
        该密钥暂无调用记录(还没有任何 IP 使用过)。
      </div>
    );
  }
  return (
    <div className="px-4 py-3">
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
        <span className="text-[11px] font-medium text-muted-foreground">
          此密钥消耗倍率
        </span>
        <span className="text-xs text-muted-foreground">×</span>
        <Input
          type="number"
          min="0.1"
          step="0.1"
          value={keyRate}
          onChange={(event) => setKeyRate(event.target.value)}
          placeholder="跟随账号"
          className="h-7 w-24 text-xs"
          aria-label="key 消耗倍率"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => saveKeyRate(false)}
          disabled={savingRate || !keyRate}
          className="h-7 text-[11px]"
        >
          {savingRate ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
          保存
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => saveKeyRate(true)}
          disabled={savingRate}
          className="h-7 text-[11px]"
        >
          清除
        </Button>
        <span className="text-[10px] text-muted-foreground">
          留空表示跟随账号倍率
        </span>
      </div>
      <p className="mb-2 text-[11px] font-medium text-muted-foreground">
        正在使用此密钥的 {rows.length} 个 IP:
      </p>
      <div className="space-y-1">
        {rows.map((row) => (
          <div
            key={row.ip}
            className="flex items-center justify-between gap-3 rounded-md bg-card px-3 py-2"
          >
            <div className="min-w-0">
              <p className="break-all font-mono text-xs text-foreground">
                {row.ip}
              </p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                {row.geo
                  ? [row.geo.city, row.geo.region, row.geo.country]
                      .filter(Boolean)
                      .join(" · ")
                  : "位置未知"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {formatNumber(row.count)} 次 · {formatCredits(row.cost)}
              </span>
              <span className="max-w-[8rem] truncate font-mono text-[10px] text-muted-foreground" title={row.lastModel}>
                {row.lastModel || "—"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {formatTime(row.lastAt)}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => ban(row.ip)}
                disabled={banning === row.ip}
                className="h-7 text-[11px]"
              >
                {banning === row.ip ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <ShieldBan className="size-3" />
                )}
                封禁
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- 账号额度 + 会员套餐(已收编进账号中心) ----------------
/* ---------------- IP 封禁管理 ---------------- */

function BansTab({
  bannedIps,
}: {
  bannedIps: KeyAccessOverview["bannedIps"];
}) {
  const router = useRouter();
  const [newIp, setNewIp] = useState("");
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState(false);
  const [confirmUnban, setConfirmUnban] = useState<string | null>(null);

  async function banGlobal() {
    if (!newIp.trim()) return;
    setWorking(true);
    try {
      const response = await fetch("/api/admin/key-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ban", ip: newIp.trim(), reason }),
      });
      if (response.ok) {
        toast.success(`已全局封禁 ${newIp.trim()}`);
        setNewIp("");
        setReason("");
        router.refresh();
      } else {
        toast.error("封禁失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setWorking(false);
    }
  }

  async function unban(ip: string, keyId?: string) {
    setConfirmUnban(null);
    try {
      const response = await fetch("/api/admin/key-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unban", ip, keyId }),
      });
      if (response.ok) {
        toast.success(`已解封 ${ip}`);
        router.refresh();
      } else {
        toast.error("解封失败");
      }
    } catch {
      toast.error("网络异常");
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>全局封禁</CardTitle>
          <CardDescription>
            封禁后该 IP 对所有密钥都无法调用。在「密钥」Tab 里可按单密钥封禁。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">IP 地址</span>
              <Input
                value={newIp}
                onChange={(event) => setNewIp(event.target.value)}
                placeholder="1.2.3.4"
                className="h-9 w-48 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-muted-foreground">原因(可选)</span>
              <Input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="滥用 / 盗刷"
                className="h-9 w-56"
              />
            </label>
            <Button onClick={banGlobal} disabled={working || !newIp.trim()}>
              {working ? (
                <Loader2 className="animate-spin" />
              ) : (
                <ShieldBan />
              )}
              全局封禁
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>已封禁 IP</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>IP</TableHead>
                <TableHead>范围</TableHead>
                <TableHead>原因</TableHead>
                <TableHead>封禁时间</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bannedIps.length === 0 ? (
                <TableEmpty colSpan={5}>暂无封禁记录</TableEmpty>
              ) : (
                bannedIps.map((ban) => (
                  <TableRow key={`${ban.ip}-${ban.scope}-${ban.keyId ?? ""}`}>
                    <TableCell className="font-mono text-xs text-foreground">
                      {ban.ip}
                    </TableCell>
                    <TableCell>
                      {ban.scope === "global" ? (
                        <Badge variant="danger">全局</Badge>
                      ) : (
                        <Badge variant="warning">单密钥</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {ban.reason || "—"}
                    </TableCell>
                    <TableCell className="text-[11px] text-muted-foreground">
                      {formatTime(ban.bannedAt)}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmUnban(ban.ip)}
                        className="h-7 text-[11px]"
                      >
                        <ShieldCheck className="size-3" />
                        解封
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmUnban !== null}
        onOpenChange={(open) => !open && setConfirmUnban(null)}
        title={`解封 ${confirmUnban}?`}
        description="解封后该 IP 即可恢复调用。"
        confirmText="确认解封"
        onConfirm={() => {
          const target = bannedIps.find((b) => b.ip === confirmUnban);
          if (confirmUnban) void unban(confirmUnban, target?.keyId);
        }}
      />
    </div>
  );
}
