import { getAnalyticsOverview } from "@/lib/analytics-store";

export default async function AdminAnalyticsPage() {
  const analytics = await getAnalyticsOverview({ recentLimit: 80 });
  const posthogHost =
    process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
  const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  const hasPosthog = Boolean(posthogKey);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          访问分析
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          自建日志（IP 脱敏 + 地域）+ 外部 PostHog / Vercel Analytics。
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "总 PV", value: analytics.totalPageViews },
          { label: "约 UV", value: analytics.uniqueVisitorsApprox },
          { label: "24h PV", value: analytics.pageViewsLast24Hours },
          { label: "7d PV", value: analytics.pageViewsLast7Days },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm"
          >
            <p className="text-xs text-neutral-400 uppercase">{card.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold">热门路径</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {analytics.topPaths.length === 0 ? (
              <li className="text-neutral-400">暂无数据</li>
            ) : (
              analytics.topPaths.map((item) => (
                <li
                  key={item.path}
                  className="flex justify-between gap-3"
                >
                  <span className="truncate font-mono text-xs text-neutral-700">
                    {item.path}
                  </span>
                  <span className="tabular-nums text-neutral-400">
                    {item.count}
                  </span>
                </li>
              ))
            )}
          </ul>
        </section>

        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold">国家 / 地区</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {analytics.topCountries.length === 0 ? (
              <li className="text-neutral-400">暂无数据（本地开发常无 geo）</li>
            ) : (
              analytics.topCountries.map((item) => (
                <li
                  key={item.country}
                  className="flex justify-between gap-3"
                >
                  <span className="font-medium">{item.country}</span>
                  <span className="tabular-nums text-neutral-400">
                    {item.count}
                  </span>
                </li>
              ))
            )}
          </ul>
        </section>

        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold">城市</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {analytics.topCities.length === 0 ? (
              <li className="text-neutral-400">暂无数据</li>
            ) : (
              analytics.topCities.map((item) => (
                <li
                  key={item.label}
                  className="flex justify-between gap-3"
                >
                  <span className="truncate">{item.label}</span>
                  <span className="tabular-nums text-neutral-400">
                    {item.count}
                  </span>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>

      <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="border-b border-neutral-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-neutral-900">
            最近访问明细
          </h2>
          <p className="mt-1 text-xs text-neutral-400">
            IP 已脱敏；完整漏斗请用 PostHog。{analytics.storageNote}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-neutral-100 bg-neutral-50 text-xs text-neutral-400 uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">时间</th>
                <th className="px-4 py-3 font-medium">路径</th>
                <th className="px-4 py-3 font-medium">IP</th>
                <th className="px-4 py-3 font-medium">地域</th>
                <th className="px-4 py-3 font-medium">来路</th>
              </tr>
            </thead>
            <tbody>
              {analytics.recentPageViews.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-10 text-center text-neutral-400"
                  >
                    还没有访问记录。打开前台页面后刷新本页。
                  </td>
                </tr>
              ) : (
                analytics.recentPageViews.map((view) => (
                  <tr
                    key={view.id}
                    className="border-b border-neutral-50 last:border-0"
                  >
                    <td className="px-4 py-3 whitespace-nowrap text-neutral-400">
                      {new Date(view.createdAt).toLocaleString("zh-CN")}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-neutral-800">
                      {view.path}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-neutral-500">
                      {view.ip}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {[view.city, view.region, view.country]
                        .filter((part) => part && part !== "—")
                        .join(" · ") || "—"}
                    </td>
                    <td className="max-w-[12rem] truncate px-4 py-3 text-xs text-neutral-400">
                      {view.referer || "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-neutral-900">
          外部分析接入
        </h2>
        <ul className="mt-3 space-y-2 text-sm text-neutral-600">
          <li>
            <span className="font-medium text-neutral-900">Vercel Analytics</span>
            ：项目开启 Web Analytics 后自动采集（组件已接入）。
          </li>
          <li>
            <span className="font-medium text-neutral-900">PostHog</span>
            ：
            {hasPosthog ? (
              <>
                已配置 Key。打开{" "}
                <a
                  href={posthogHost.replace(/\/$/, "")}
                  target="_blank"
                  rel="noreferrer"
                  className="text-violet-600 underline"
                >
                  PostHog Dashboard
                </a>{" "}
                查看漏斗 / 地域 / Session。
              </>
            ) : (
              <>
                在环境变量设置{" "}
                <code className="rounded bg-neutral-100 px-1 text-xs">
                  NEXT_PUBLIC_POSTHOG_KEY
                </code>{" "}
                与可选{" "}
                <code className="rounded bg-neutral-100 px-1 text-xs">
                  NEXT_PUBLIC_POSTHOG_HOST
                </code>
                。
              </>
            )}
          </li>
        </ul>
      </section>
    </div>
  );
}
