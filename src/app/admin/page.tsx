import Link from "next/link";
import {
  Users,
  Sparkles,
  FileText,
  ImageIcon,
  Zap,
  Coins,
  ArrowRight,
  KeyRound,
  Network,
  Ticket,
  BarChart3,
  Crown,
} from "lucide-react";
import {
  getAdminDashboardStats,
  getAdminApiOverview,
  getAdminQuickStats,
} from "@/lib/admin";
import { getUsageTimeseries } from "@/lib/quota-store";
import { getRedemptionStats } from "@/lib/redemption-store";
import { StatCard } from "@/components/admin/stat-card";
import {
  Card,
  CardHeader,
  CardTitle,
  CardAction,
  CardContent,
} from "@/components/ui/card";
import { TrendChart, BreakdownBars } from "@/components/ui/chart";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

function formatCost(value: number): string {
  return `${value.toFixed(2)}`;
}

export default async function AdminDashboardPage() {
  const [stats, apiOverview, usageSeries, quickStats, redeemStats] =
    await Promise.all([
      getAdminDashboardStats(),
      getAdminApiOverview(),
      getUsageTimeseries(7),
      getAdminQuickStats(),
      getRedemptionStats(),
    ]);

  const dailySeries = stats.analytics.dailyPageViews.map((item) => ({
    label: item.date.slice(5),
    value: item.count,
  }));
  const countrySeries = stats.analytics.topCountries
    .slice(0, 8)
    .map((item) => ({ name: item.country, value: item.count }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          运营总览
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          业务指标 + 访问概览。细粒度漏斗请看 PostHog / Vercel Analytics。
        </p>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="注册用户"
          value={formatNumber(stats.totalUsers)}
          sub={`近 7 日 +${stats.newUsersLast7Days}`}
          icon={Users}
          accent="violet"
        />
        <StatCard
          label="创始成员"
          value={formatNumber(stats.earlyMembers)}
          icon={Sparkles}
          accent="amber"
        />
        <StatCard
          label="帖子"
          value={formatNumber(stats.totalPosts)}
          sub={`近 7 日 +${stats.newPostsLast7Days}`}
          icon={FileText}
          accent="sky"
        />
        <StatCard
          label="作品"
          value={formatNumber(stats.totalWorks)}
          icon={ImageIcon}
          accent="emerald"
        />
        <StatCard
          label="今日 API 消耗"
          value={formatCost(apiOverview.dailyCost)}
          sub={`${apiOverview.enabledModelCount}/${apiOverview.modelCount} 模型可用`}
          icon={Zap}
          accent="neutral"
        />
        <StatCard
          label="今日 Token"
          value={formatCompact(apiOverview.dailyTokens)}
          sub="全站累计"
          icon={Coins}
          accent="violet"
        />
      </div>

      {/* 快捷管理:一页直达所有后台功能,不用在侧边栏里找 */}
      <div>
        <h3 className="mb-3 text-sm font-semibold text-foreground">快捷管理</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          {[
            {
              href: "/admin/accounts",
              icon: Crown,
              title: "账号中心",
              desc: "套餐 · 额度 · 倍率 · 封号",
              stat: `付费 ${Object.entries(quickStats.planCounts)
                .filter(([id]) => id !== "free")
                .reduce((sum, [, n]) => sum + n, 0)} · 7日内到期 ${quickStats.expiringSoon}`,
            },
            {
              href: "/admin/redeem",
              icon: Ticket,
              title: "兑换码",
              desc: "限时额度 · 会员 · 无限体验卡",
              stat: `累计兑换 ${redeemStats.totalRedemptions} 次`,
            },
            {
              href: "/admin/access",
              icon: KeyRound,
              title: "密钥与 IP",
              desc: "密钥分布 · 倍率 · IP 封禁",
              stat: `已封 IP ${quickStats.bannedIps}`,
            },
            {
              href: "/admin/assoc",
              icon: Network,
              title: "关联风控",
              desc: "多账号团伙 · 设备指纹 · 封号",
              stat: `已封号 ${quickStats.bannedUsers}`,
            },
            {
              href: "/admin/members",
              icon: Users,
              title: "用户与内容",
              desc: "用户 · 帖子 · 作品管理",
              stat: `用户 ${formatNumber(stats.totalUsers)}`,
            },
            {
              href: "/admin/analytics",
              icon: BarChart3,
              title: "访问分析",
              desc: "流量 · 地域 · 来源",
              stat: `今日 ${stats.analytics.pageViewsLast24Hours} 次访问`,
            },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="group">
              <Card className="h-full transition-shadow hover:shadow-md">
                <CardContent className="flex h-full flex-col gap-2 px-4 py-4">
                  <div className="flex items-center justify-between">
                    <item.icon className="size-4 text-muted-foreground transition-colors group-hover:text-foreground" />
                    <ArrowRight className="size-3.5 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {item.desc}
                    </p>
                  </div>
                  <p className="mt-auto text-[11px] tabular-nums text-muted-foreground">
                    {item.stat}
                  </p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </div>

      {/* Trend charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>近 7 日访问趋势</CardTitle>
            <CardAction>
              <Link
                href="/admin/analytics"
                className="inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700"
              >
                查看明细 <ArrowRight className="size-3" />
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <TrendChart
              data={dailySeries}
              series={[{ key: "value", label: "访问量" }]}
              height={240}
              format="number"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>近 7 日 API Token 与消耗</CardTitle>
          </CardHeader>
          <CardContent>
            <TrendChart
              data={usageSeries}
              series={[
                { key: "tokens", label: "Token" },
                { key: "cost", label: "消耗" },
              ]}
              height={240}
              showLegend
              format="compact"
            />
          </CardContent>
        </Card>
      </div>

      {/* Geo breakdown */}
      <Card>
        <CardHeader>
          <CardTitle>地域 Top</CardTitle>
        </CardHeader>
        <CardContent>
          <BreakdownBars data={countrySeries} height={240} format="number" />
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <p className="text-sm font-medium text-foreground">存储说明</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {stats.analytics.storageNote}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
