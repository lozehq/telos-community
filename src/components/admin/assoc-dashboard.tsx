"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Ban,
  ChevronDown,
  ChevronRight,
  Fingerprint,
  Globe,
  Loader2,
  MonitorSmartphone,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { AssocCluster, AssocOverview, IpAssocGroup } from "@/lib/admin";
import type { IpIntel } from "@/lib/ip-intel";
import { formatCredits } from "@/lib/pricing";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";

type PendingAction =
  | { kind: "banIp"; ip: string }
  | { kind: "unbanIp"; ip: string }
  | { kind: "banUser"; userId: string; name: string }
  | { kind: "unbanUser"; userId: string; name: string }
  | { kind: "banUsers"; userIds: string[]; label: string }
  | null;

function formatTime(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
}

function geoLabel(group: IpAssocGroup): string {
  if (!group.geo) return "";
  const parts = [group.geo.country, group.geo.city].filter(
    (part) => part && part !== "—",
  );
  return parts.join(" · ");
}

function accountCountBadge(count: number) {
  if (count >= 5) return <Badge variant="danger">{count} 个账号</Badge>;
  if (count >= 2) return <Badge variant="warning">{count} 个账号</Badge>;
  return <Badge variant="secondary">{count} 个账号</Badge>;
}

/** 置信度徽标:≥60 高危 / 30-59 疑似 / <30 弱关联(可能误报)。 */
function confidenceBadge(confidence: number) {
  if (confidence >= 60) {
    return <Badge variant="danger">高危 {confidence}</Badge>;
  }
  if (confidence >= 30) {
    return <Badge variant="warning">疑似 {confidence}</Badge>;
  }
  return <Badge variant="secondary">弱关联 {confidence}</Badge>;
}

/** VPN/代理/机房 等 IP 风险标记。 */
function IntelBadges({ intel }: { intel: IpIntel | null | undefined }) {
  if (!intel) return null;
  return (
    <span className="inline-flex items-center gap-1">
      {intel.vpn ? <Badge variant="warning">VPN</Badge> : null}
      {intel.proxy ? <Badge variant="warning">代理</Badge> : null}
      {intel.tor ? <Badge variant="danger">Tor</Badge> : null}
      {intel.datacenter ? <Badge variant="outline">机房</Badge> : null}
      {intel.org ? (
        <span className="text-[10px] text-muted-foreground">{intel.org}</span>
      ) : null}
    </span>
  );
}

/** Inline quota editor for one account row (限额). */
function QuotaEditor({
  userId,
  onDone,
}: {
  userId: string;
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
      const response = await fetch("/api/admin/assoc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setQuota", userId, limitCredits: limit }),
      });
      if (response.ok) {
        toast.success(`已把额度上限设为 ${limit}`);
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
    <span className="inline-flex items-center gap-1">
      <Input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="限额"
        className="h-7 w-20 px-2 text-xs"
        type="number"
        min={0}
      />
      <Button
        size="sm"
        variant="outline"
        className="h-7 px-2 text-xs"
        onClick={save}
        disabled={saving || value.trim() === ""}
      >
        {saving ? <Loader2 className="size-3 animate-spin" /> : "限额"}
      </Button>
    </span>
  );
}

/** 单个账号行(簇视图与 IP 视图共用)。 */
function AccountRow({
  account,
  onAction,
  onChanged,
}: {
  account: AssocCluster["accounts"][number];
  onAction: (action: PendingAction) => void;
  onChanged: () => void;
}) {
  return (
    <tr className="border-b border-border/50 last:border-0">
      <td className="py-2 pr-2">
        <p className="text-xs font-medium text-foreground">
          {account.displayName}
          {account.isAdmin ? (
            <Badge variant="violet" className="ml-1.5">
              管理员
            </Badge>
          ) : null}
          {account.banned ? (
            <Badge variant="danger" className="ml-1.5">
              已封号
            </Badge>
          ) : null}
        </p>
        <p className="text-[11px] text-muted-foreground">{account.email}</p>
      </td>
      <td className="whitespace-nowrap px-2 py-2 text-[11px] tabular-nums text-muted-foreground">
        <span title="该账号使用过的 IP 数(≥3 为频繁换 IP)">
          IP×{account.ipCount}
        </span>
        {" · "}
        <span title="该账号使用过的设备指纹数">
          设备×{account.deviceCount}
        </span>
        {account.callsOnIp > 0 ? (
          <>
            {" · "}
            <span
              className={cn(
                account.callsOnIp >= 5
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground",
              )}
              title="该账号在此 IP 上的关联事件数(注册/登录/调用)。≥5 = 常驻,1-2 = 可能路过公共出口"
            >
              本IP×{account.callsOnIp}
            </span>
          </>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-2 py-2 text-[11px] text-muted-foreground">
        注册 {new Date(account.createdAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}
      </td>
      <td className="py-2 pl-2">
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <QuotaEditor userId={account.userId} onDone={onChanged} />
          {!account.isAdmin ? (
            account.banned ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                onClick={() =>
                  onAction({
                    kind: "unbanUser",
                    userId: account.userId,
                    name: account.displayName,
                  })
                }
              >
                解封
              </Button>
            ) : (
              <Button
                size="sm"
                variant="destructive"
                className="h-7 px-2 text-xs"
                onClick={() =>
                  onAction({
                    kind: "banUser",
                    userId: account.userId,
                    name: account.displayName,
                  })
                }
              >
                封号
              </Button>
            )
          ) : null}
        </div>
      </td>
    </tr>
  );
}

export function AssocDashboard({
  overview,
  initialQuery = "",
  initialTab = "clusters",
}: {
  overview: AssocOverview;
  /** 深链预填:/admin/assoc?ip=x 从审计页跳转过来时直接搜索该 IP。 */
  initialQuery?: string;
  initialTab?: "clusters" | "ips";
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"clusters" | "ips">(initialTab);
  const [query, setQuery] = useState(initialQuery);
  const [multiOnly, setMultiOnly] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<PendingAction>(null);
  const [acting, setActing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [checkingIp, setCheckingIp] = useState<string | null>(null);
  const [intelOverride, setIntelOverride] = useState<Record<string, IpIntel>>({});

  const q = query.trim().toLowerCase();

  const filteredClusters = useMemo(() => {
    return overview.clusters.filter((cluster) => {
      if (multiOnly && cluster.accounts.length < 2) return false;
      if (!q) return true;
      if (cluster.ips.some((ip) => ip.toLowerCase().includes(q))) return true;
      return cluster.accounts.some(
        (account) =>
          account.email.toLowerCase().includes(q) ||
          account.displayName.toLowerCase().includes(q),
      );
    });
  }, [overview.clusters, q, multiOnly]);

  const filteredGroups = useMemo(() => {
    return overview.groups.filter((group) => {
      if (multiOnly && group.accounts.length < 2) return false;
      if (!q) return true;
      if (group.ip.toLowerCase().includes(q)) return true;
      return group.accounts.some(
        (account) =>
          account.email.toLowerCase().includes(q) ||
          account.displayName.toLowerCase().includes(q),
      );
    });
  }, [overview.groups, q, multiOnly]);

  function refresh() {
    setRefreshing(true);
    router.refresh();
    setTimeout(() => setRefreshing(false), 600);
  }

  function toggle(key: string) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function checkIp(ip: string) {
    setCheckingIp(ip);
    try {
      const response = await fetch("/api/admin/assoc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "checkIp", ip }),
      });
      const data = (await response.json()) as {
        error?: string;
        intel?: IpIntel;
      };
      if (response.ok && data.intel) {
        setIntelOverride((prev) => ({ ...prev, [ip]: data.intel! }));
        const flags = [
          data.intel.vpn && "VPN",
          data.intel.proxy && "代理",
          data.intel.tor && "Tor",
          data.intel.datacenter && "机房",
        ].filter(Boolean);
        toast.success(
          flags.length > 0
            ? `${ip} 命中:${flags.join(" / ")}`
            : `${ip} 未命中 VPN/代理/机房`,
        );
      } else {
        toast.error(data.error ?? "查询失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setCheckingIp(null);
    }
  }

  async function runPending() {
    if (!pending) return;
    setActing(true);
    try {
      const body =
        pending.kind === "banIp" || pending.kind === "unbanIp"
          ? { action: pending.kind, ip: pending.ip }
          : pending.kind === "banUsers"
            ? { action: "banUsers", userIds: pending.userIds }
            : { action: pending.kind, userId: pending.userId };
      const response = await fetch("/api/admin/assoc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as {
        error?: string;
        banned?: number;
        skipped?: number;
      };
      if (response.ok) {
        if (pending.kind === "banUsers") {
          toast.success(
            `已封号 ${data.banned ?? 0} 个账号${
              data.skipped ? `(跳过 ${data.skipped}:管理员/已封/不存在)` : ""
            }`,
          );
        } else {
          const messages = {
            banIp: "已封禁该 IP(全局)",
            unbanIp: "已解除该 IP 的封禁",
            banUser: "已封号:登录、会话与 API 密钥即刻失效",
            unbanUser: "已解封该账号",
          } as const;
          toast.success(messages[pending.kind]);
        }
        setPending(null);
        router.refresh();
      } else {
        toast.error(data.error ?? "操作失败");
      }
    } catch {
      toast.error("网络异常");
    } finally {
      setActing(false);
    }
  }

  /** 收集一组账号里可封的 id(排除管理员与已封)。 */
  function bannableIds(
    accounts: Array<{ userId: string; isAdmin: boolean; banned: boolean }>,
  ): string[] {
    return accounts
      .filter((account) => !account.isAdmin && !account.banned)
      .map((account) => account.userId);
  }

  const { stats } = overview;
  const intelFor = (ip: string, fallback: IpIntel | null) =>
    intelOverride[ip] ?? fallback;

  // 当前筛选视图里所有可封账号(去重、排除管理员与已封)——"一键全部封号"。
  const filteredBannable = useMemo(() => {
    const accounts =
      tab === "clusters"
        ? filteredClusters.flatMap((cluster) => cluster.accounts)
        : filteredGroups.flatMap((group) => group.accounts);
    return [...new Set(bannableIds(accounts))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, filteredClusters, filteredGroups]);

  return (
    <div className="space-y-4">
      {/* 统计条 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {[
          { label: "高危簇", value: stats.highRiskClusters, icon: ShieldAlert },
          { label: "多账号簇", value: stats.multiAccountClusters, icon: Network },
          { label: "多账号 IP", value: stats.multiAccountIps, icon: Globe },
          { label: "VPN/代理 IP", value: stats.vpnLikeIps, icon: ShieldAlert },
          { label: "频繁换 IP 账号", value: stats.hoppingAccounts, icon: MonitorSmartphone },
          {
            label: "已封 IP / 号",
            value: `${stats.bannedIps} / ${stats.bannedUsers}`,
            icon: Ban,
          },
        ].map((item) => (
          <Card key={item.label}>
            <CardContent className="flex items-center gap-3 px-4 py-3">
              <item.icon className="size-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="text-lg font-bold tabular-nums text-foreground">
                  {item.value}
                </p>
                <p className="text-[11px] text-muted-foreground">{item.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* 工具条 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-border p-0.5">
          <Button
            size="sm"
            variant={tab === "clusters" ? "default" : "ghost"}
            className="h-7 text-xs"
            onClick={() => setTab("clusters")}
          >
            <Network className="size-3.5" />
            关联簇
          </Button>
          <Button
            size="sm"
            variant={tab === "ips" ? "default" : "ghost"}
            className="h-7 text-xs"
            onClick={() => setTab("ips")}
          >
            <Globe className="size-3.5" />
            IP 视图
          </Button>
        </div>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索 IP / 邮箱 / 用户名"
          className="h-9 w-full max-w-xs"
        />
        <Button
          variant={multiOnly ? "default" : "outline"}
          size="sm"
          onClick={() => setMultiOnly((v) => !v)}
        >
          只看多账号
        </Button>
        <Button
          variant="destructive"
          size="sm"
          disabled={filteredBannable.length === 0}
          onClick={() =>
            setPending({
              kind: "banUsers",
              userIds: filteredBannable,
              label:
                tab === "clusters" ? "当前筛选的关联簇" : "当前筛选的 IP 组",
            })
          }
        >
          <Ban className="size-3.5" />
          一键全部封号 ({filteredBannable.length})
        </Button>
        <span className="text-xs text-muted-foreground">
          {tab === "clusters"
            ? `${filteredClusters.length} 个簇`
            : `${filteredGroups.length} 个 IP`}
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

      {/* 关联簇视图 */}
      {tab === "clusters" ? (
        <div className="space-y-2">
          {filteredClusters.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                暂无关联簇
              </CardContent>
            </Card>
          ) : (
            filteredClusters.map((cluster) => {
              const key = `cluster:${cluster.id}`;
              const isOpen = Boolean(expanded[key]);
              return (
                <Card
                  key={cluster.id}
                  className={cn(
                    "overflow-hidden",
                    cluster.accounts.length >= 5 && "border-destructive/40",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      onClick={() => toggle(key)}
                    >
                      {isOpen ? (
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="font-mono text-sm font-semibold text-foreground">
                        簇 #{cluster.id}
                      </span>
                      {accountCountBadge(cluster.accounts.length)}
                      {confidenceBadge(cluster.confidence)}
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {cluster.flags.map((flag) => (
                        <Badge
                          key={flag}
                          variant={
                            flag.includes("设备") ||
                            flag.includes("规模") ||
                            flag.includes("自动化")
                              ? "danger"
                              : "warning"
                          }
                        >
                          {flag}
                        </Badge>
                      ))}
                      <span className="hidden text-[11px] tabular-nums text-muted-foreground md:inline">
                        {cluster.ips.length} IP · {cluster.deviceCount} 设备 ·
                        消耗 {formatCredits(cluster.apiCost)}
                      </span>
                      {(() => {
                        const ids = bannableIds(cluster.accounts);
                        return ids.length > 1 ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-7 px-2 text-xs"
                            onClick={() =>
                              setPending({
                                kind: "banUsers",
                                userIds: ids,
                                label: `簇 #${cluster.id}`,
                              })
                            }
                          >
                            <Ban className="size-3" />
                            整簇封号({ids.length})
                          </Button>
                        ) : null;
                      })()}
                    </div>
                  </div>

                  {isOpen ? (
                    <div className="border-t border-border bg-muted/30 px-4 py-2">
                      {cluster.evidence.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 border-b border-border/50 py-2">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            证据链:
                          </span>
                          {cluster.evidence.map((item) => (
                            <Badge key={item} variant="outline">
                              {item}
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                      <table className="w-full text-sm">
                        <tbody>
                          {cluster.accounts.map((account) => (
                            <AccountRow
                              key={account.userId}
                              account={account}
                              onAction={setPending}
                              onChanged={() => router.refresh()}
                            />
                          ))}
                        </tbody>
                      </table>
                      <div className="flex flex-wrap items-center gap-1.5 py-2">
                        <span className="text-[11px] text-muted-foreground">
                          关联 IP:
                        </span>
                        {cluster.ips.map((ip) => (
                          <span
                            key={ip}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[11px]"
                          >
                            {ip}
                            {overview.groups.find((g) => g.ip === ip)?.banned ? (
                              <Badge variant="danger">已封</Badge>
                            ) : null}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </Card>
              );
            })
          )}
        </div>
      ) : null}

      {/* IP 视图 */}
      {tab === "ips" ? (
        <div className="space-y-2">
          {filteredGroups.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                暂无关联数据
              </CardContent>
            </Card>
          ) : (
            filteredGroups.map((group) => {
              const isOpen = Boolean(expanded[group.ip]);
              const intel = intelFor(group.ip, group.intel);
              return (
                <Card
                  key={group.ip}
                  className={cn(
                    "overflow-hidden",
                    group.accounts.length >= 5 && "border-destructive/40",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      onClick={() => toggle(group.ip)}
                    >
                      {isOpen ? (
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {group.ip}
                      </span>
                      {geoLabel(group) ? (
                        <span className="hidden text-[11px] text-muted-foreground sm:inline">
                          {geoLabel(group)}
                        </span>
                      ) : null}
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      {accountCountBadge(group.accounts.length)}
                      {group.accounts.length > 1 && !group.edgeStrong ? (
                        <Badge variant="outline" >弱关联·可能公共出口</Badge>
                      ) : null}
                      {group.adminSeen ? (
                        <span
                          className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground"
                          title="该 IP 上有管理员密钥的调用流量(可能是你自己的测试或密钥被共享),不参与关联判定"
                        >
                          管理员密钥流量
                        </span>
                      ) : null}
                      <IntelBadges intel={intel} />
                      {group.banned ? (
                        <Badge variant="danger">IP 已封禁</Badge>
                      ) : null}
                      <span className="hidden text-[11px] tabular-nums text-muted-foreground md:inline">
                        调用 {group.apiCalls} · 消耗 {formatCredits(group.apiCost)}
                      </span>
                      <span className="hidden text-[11px] text-muted-foreground lg:inline">
                        最近 {formatTime(group.lastSeen)}
                      </span>
                      {!intel ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() => checkIp(group.ip)}
                          disabled={checkingIp === group.ip}
                        >
                          {checkingIp === group.ip ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Fingerprint className="size-3" />
                          )}
                          检测
                        </Button>
                      ) : null}
                      {(() => {
                        const ids = bannableIds(group.accounts);
                        return ids.length > 1 ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs text-destructive hover:bg-destructive/10"
                            onClick={() =>
                              setPending({
                                kind: "banUsers",
                                userIds: ids,
                                label: `IP ${group.ip} 下`,
                              })
                            }
                          >
                            <Ban className="size-3" />
                            封号×{ids.length}
                          </Button>
                        ) : null;
                      })()}
                      {group.banned ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs"
                          onClick={() =>
                            setPending({ kind: "unbanIp", ip: group.ip })
                          }
                        >
                          解封 IP
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="destructive"
                          className="h-7 text-xs"
                          onClick={() =>
                            setPending({ kind: "banIp", ip: group.ip })
                          }
                        >
                          封禁 IP
                        </Button>
                      )}
                    </div>
                  </div>

                  {isOpen ? (
                    <div className="border-t border-border bg-muted/30 px-4 py-2">
                      <table className="w-full text-sm">
                        <tbody>
                          {group.accounts.map((account) => (
                            <AccountRow
                              key={account.userId}
                              account={account}
                              onAction={setPending}
                              onChanged={() => router.refresh()}
                            />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </Card>
              );
            })
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={
          pending?.kind === "banIp"
            ? `封禁 IP ${pending.ip}?`
            : pending?.kind === "unbanIp"
              ? `解封 IP ${pending.ip}?`
              : pending?.kind === "banUser"
                ? `封禁账号「${pending.name}」?`
                : pending?.kind === "unbanUser"
                  ? `解封账号「${pending.name}」?`
                  : pending?.kind === "banUsers"
                    ? `一键封禁${pending.label}的 ${pending.userIds.length} 个账号?`
                    : ""
        }
        description={
          pending?.kind === "banIp"
            ? "该 IP 的所有请求(含其下全部账号的 API 调用)将被立即拒绝。"
            : pending?.kind === "banUser"
              ? "该账号将立即无法登录、现有会话失效、名下所有 API 密钥被拒绝。"
              : pending?.kind === "unbanUser"
                ? "该账号将恢复登录与 API 访问。"
                : pending?.kind === "banUsers"
                  ? "这些账号将立即无法登录、会话失效、API 密钥被拒,并各自收到含原因的站内通知。管理员与已封账号自动跳过。"
                  : undefined
        }
        confirmText={
          pending?.kind === "banIp"
            ? "确认封禁"
            : pending?.kind === "banUser"
              ? "确认封号"
              : pending?.kind === "banUsers"
                ? "全部封号"
                : "确认"
        }
        destructive={
          pending?.kind === "banIp" ||
          pending?.kind === "banUser" ||
          pending?.kind === "banUsers"
        }
        loading={acting}
        onConfirm={runPending}
      />
    </div>
  );
}
