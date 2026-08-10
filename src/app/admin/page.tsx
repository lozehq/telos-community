import Link from "next/link";
import {
  Users,
  Sparkles,
  FileText,
  ImageIcon,
  Eye,
  Fingerprint,
  ArrowRight,
} from "lucide-react";
import { getAdminDashboardStats } from "@/lib/admin";
import { StatCard } from "@/components/admin/stat-card";
import {
  Card,
  CardHeader,
  CardTitle,
  CardAction,
  CardContent,
} from "@/components/ui/card";
import { AreaChart, BarList } from "@/components/ui/mini-chart";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

export default async function AdminDashboardPage() {
  const stats = await getAdminDashboardStats();
  const dailySeries = stats.analytics.dailyPageViews.map((item) => ({
    label: item.date.slice(5),
    value: item.count,
  }));
  const countrySeries = stats.analytics.topCountries
    .slice(0, 6)
    .map((item) => ({ label: item.country, value: item.count }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-neutral-950">
          运营总览
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          业务指标 + 访问概览。细粒度漏斗请看 PostHog / Vercel Analytics。
        </p>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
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
          label="页面访问 (PV)"
          value={formatNumber(stats.analytics.totalPageViews)}
          sub={`24h ${stats.analytics.pageViewsLast24Hours} · 7d ${stats.analytics.pageViewsLast7Days}`}
          icon={Eye}
          accent="neutral"
        />
        <StatCard
          label="约独立访客"
          value={formatNumber(stats.analytics.uniqueVisitorsApprox)}
          sub="按 IP hash 去重"
          icon={Fingerprint}
          accent="violet"
        />
      </div>

      {/* Trend + geo */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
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
            <AreaChart data={dailySeries} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>地域 Top</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              data={countrySeries}
              emptyText="暂无访问数据"
              valueFormatter={formatNumber}
            />
          </CardContent>
        </Card>
      </div>

      <Card className="border-amber-200 bg-amber-50/60">
        <CardContent>
          <p className="text-sm font-medium text-amber-900">存储说明</p>
          <p className="mt-1 text-sm text-amber-800/90">
            {stats.analytics.storageNote}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
