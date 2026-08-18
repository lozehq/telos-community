import { Eye, Fingerprint, Clock, CalendarDays } from "lucide-react";
import { getAnalyticsOverview } from "@/lib/analytics-store";
import { StatCard } from "@/components/admin/stat-card";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@/components/ui/card";
import { TrendChart, BreakdownBars } from "@/components/ui/chart";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";

export const dynamic = "force-dynamic";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

export default async function AdminAnalyticsPage() {
  const analytics = await getAnalyticsOverview({ recentLimit: 80 });

  const dailySeries = analytics.dailyPageViews.map((item) => ({
    label: item.date.slice(5),
    value: item.count,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          访问分析
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          自建访问日志（IP 脱敏 + 离线 GeoIP 地域），无第三方追踪脚本。
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="总 PV"
          value={formatNumber(analytics.totalPageViews)}
          icon={Eye}
          accent="violet"
        />
        <StatCard
          label="约 UV"
          value={formatNumber(analytics.uniqueVisitorsApprox)}
          icon={Fingerprint}
          accent="emerald"
        />
        <StatCard
          label="24h PV"
          value={formatNumber(analytics.pageViewsLast24Hours)}
          icon={Clock}
          accent="sky"
        />
        <StatCard
          label="7d PV"
          value={formatNumber(analytics.pageViewsLast7Days)}
          icon={CalendarDays}
          accent="amber"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>近 7 日访问趋势</CardTitle>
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

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>热门路径</CardTitle>
          </CardHeader>
          <CardContent>
            <BreakdownBars
              data={analytics.topPaths.map((item) => ({
                name: item.path,
                value: item.count,
              }))}
              format="number"
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>国家 / 地区</CardTitle>
          </CardHeader>
          <CardContent>
            <BreakdownBars
              data={analytics.topCountries.map((item) => ({
                name: item.country,
                value: item.count,
              }))}
              format="number"
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>城市</CardTitle>
          </CardHeader>
          <CardContent>
            <BreakdownBars
              data={analytics.topCities.map((item) => ({
                name: item.label,
                value: item.count,
              }))}
              format="number"
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>最近访问明细</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>时间</TableHead>
                <TableHead>路径</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>地域</TableHead>
                <TableHead>来路</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {analytics.recentPageViews.length === 0 ? (
                <TableEmpty colSpan={5}>
                  还没有访问记录。打开前台页面后刷新本页。
                </TableEmpty>
              ) : (
                analytics.recentPageViews.map((view) => (
                  <TableRow key={view.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {new Date(view.createdAt).toLocaleString("zh-CN", {
                        hour12: false,
                        timeZone: "Asia/Shanghai",
                      })}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-foreground">
                      {view.path}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {view.ip}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {[view.city, view.region, view.country]
                        .filter((part) => part && part !== "—")
                        .join(" · ") || "—"}
                    </TableCell>
                    <TableCell className="max-w-[12rem] truncate text-xs text-muted-foreground">
                      {view.referer || "—"}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">{analytics.storageNote}</p>
    </div>
  );
}
