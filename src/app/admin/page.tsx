import Link from "next/link";
import { getAdminDashboardStats } from "@/lib/admin";

function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-medium tracking-wide text-neutral-400 uppercase">
        {label}
      </p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900">
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-neutral-400">{hint}</p> : null}
    </div>
  );
}

export default async function AdminDashboardPage() {
  const stats = await getAdminDashboardStats();
  const maxDaily = Math.max(
    1,
    ...stats.analytics.dailyPageViews.map((item) => item.count),
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          总览
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          业务指标 + 访问概览。细粒度漏斗请看 PostHog / Vercel Analytics。
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="注册用户"
          value={stats.totalUsers}
          hint={`近 7 日 +${stats.newUsersLast7Days}`}
        />
        <StatCard label="Founders" value={stats.earlyMembers} />
        <StatCard
          label="帖子"
          value={stats.totalPosts}
          hint={`近 7 日 +${stats.newPostsLast7Days}`}
        />
        <StatCard label="作品" value={stats.totalWorks} />
        <StatCard
          label="页面访问 (PV)"
          value={stats.analytics.totalPageViews}
          hint={`24h ${stats.analytics.pageViewsLast24Hours} · 7d ${stats.analytics.pageViewsLast7Days}`}
        />
        <StatCard
          label="约独立访客"
          value={stats.analytics.uniqueVisitorsApprox}
          hint="按 IP hash 去重"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-neutral-900">
              近 7 日访问
            </h2>
            <Link
              href="/admin/analytics"
              className="text-xs font-medium text-violet-600 hover:text-violet-700"
            >
              查看明细 →
            </Link>
          </div>
          <div className="mt-5 flex h-36 items-end gap-2">
            {stats.analytics.dailyPageViews.map((day) => (
              <div
                key={day.date}
                className="flex flex-1 flex-col items-center gap-2"
              >
                <div
                  className="w-full rounded-t-md bg-violet-500/90"
                  style={{
                    height: `${Math.max(6, (day.count / maxDaily) * 100)}%`,
                  }}
                  title={`${day.date}: ${day.count}`}
                />
                <span className="text-[10px] text-neutral-400">
                  {day.date.slice(5)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-neutral-900">地域 Top</h2>
          <ul className="mt-4 space-y-2">
            {stats.analytics.topCountries.length === 0 ? (
              <li className="text-sm text-neutral-400">暂无访问数据</li>
            ) : (
              stats.analytics.topCountries.slice(0, 6).map((item) => (
                <li
                  key={item.country}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="font-medium text-neutral-700">
                    {item.country}
                  </span>
                  <span className="tabular-nums text-neutral-400">
                    {item.count}
                  </span>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>

      <section className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
        <p className="font-medium">存储说明</p>
        <p className="mt-1 text-amber-800/90">{stats.analytics.storageNote}</p>
      </section>
    </div>
  );
}
