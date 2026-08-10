import {
  countEarlyMembers,
  countUsers,
  countUsersCreatedSince,
  findUsersByIds,
  listUsersForAdmin,
  type AdminUserListItem,
} from "@/lib/user-store";
import {
  getKeyAudit,
  getIpAudit,
  getModelAudit,
  getRecentApiCalls,
  type ApiCallAudit,
  type IpAuditRow,
  type KeyAuditRow,
  type ModelAuditRow,
} from "@/lib/api-audit-store";
import {
  countPosts,
  countPostsCreatedSince,
  countWorks,
  listPosts,
  listWorks,
  type CommunityPostRecord,
  type CommunityWorkRecord,
} from "@/lib/content-store";
import {
  getAnalyticsOverview,
  type AnalyticsOverview,
} from "@/lib/analytics-store";
import { getUpstreamConfig, getPriceMultiplier } from "@/lib/api-config-store";
import { getModelCards, type ModelCardView } from "@/lib/models-view";
import { getDailyUsage } from "@/lib/quota-store";

export type AdminDashboardStats = {
  totalUsers: number;
  earlyMembers: number;
  newUsersLast7Days: number;
  totalPosts: number;
  newPostsLast7Days: number;
  totalWorks: number;
  analytics: AnalyticsOverview;
};

export async function getAdminDashboardStats(): Promise<AdminDashboardStats> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [
    totalUsers,
    earlyMembers,
    newUsersLast7Days,
    totalPosts,
    newPostsLast7Days,
    totalWorks,
    analytics,
  ] = await Promise.all([
    countUsers(),
    countEarlyMembers(),
    countUsersCreatedSince(sevenDaysAgo),
    countPosts(),
    countPostsCreatedSince(sevenDaysAgo),
    countWorks(),
    getAnalyticsOverview({ recentLimit: 20 }),
  ]);

  return {
    totalUsers,
    earlyMembers,
    newUsersLast7Days,
    totalPosts,
    newPostsLast7Days,
    totalWorks,
    analytics,
  };
}

export async function getAdminUsers(): Promise<AdminUserListItem[]> {
  return listUsersForAdmin();
}

export async function getAdminPosts(): Promise<CommunityPostRecord[]> {
  return listPosts({ limit: 100 });
}

export async function getAdminWorks(): Promise<CommunityWorkRecord[]> {
  return listWorks({ limit: 100 });
}

export type AdminApiOverview = {
  upstreamConfigured: boolean;
  upstreamBaseUrl: string;
  modelCount: number;
  enabledModelCount: number;
  models: ModelCardView[];
  dailyTokens: number;
  dailyCost: number;
  priceMultiplier: number;
};

/**
 * Aggregate for the /admin/api page: upstream status, model catalog (with
 * pricing + health), the platform price multiplier, and today's site-wide
 * token/cost usage.
 */
export async function getAdminApiOverview(): Promise<AdminApiOverview> {
  const [upstream, models, daily, priceMultiplier] = await Promise.all([
    getUpstreamConfig(),
    getModelCards({ enabledOnly: false }),
    getDailyUsage(),
    getPriceMultiplier(),
  ]);

  return {
    upstreamConfigured: Boolean(upstream.baseUrl && upstream.apiKey),
    upstreamBaseUrl: upstream.baseUrl,
    modelCount: models.length,
    enabledModelCount: models.filter((model) => model.enabled).length,
    models,
    dailyTokens: daily.tokens,
    dailyCost: daily.cost,
    priceMultiplier,
  };
}

/** Owner (email/displayName) attached to an audit row for readable display. */
type WithOwner = { email: string; displayName: string };

export type ApiUsageAudit = {
  totals: { calls: number; totalTokens: number; cost: number };
  keys: Array<KeyAuditRow & WithOwner>;
  ips: IpAuditRow[];
  models: ModelAuditRow[];
  recent: Array<ApiCallAudit & WithOwner>;
};

/**
 * Aggregate for the /admin/api-usage page: complete lifetime totals per API
 * key, per client IP, and per model, plus the most recent individual calls —
 * each enriched with the owning user's email/name for readability.
 */
export async function getApiUsageAudit(): Promise<ApiUsageAudit> {
  const [keys, ips, models, recent] = await Promise.all([
    getKeyAudit(),
    getIpAudit(),
    getModelAudit(),
    getRecentApiCalls(300),
  ]);

  const userIds = [
    ...new Set(
      [...keys.map((k) => k.userId), ...recent.map((r) => r.userId)].filter(
        Boolean,
      ),
    ),
  ];
  const usersById = await findUsersByIds(userIds);
  const ownerFor = (userId: string): WithOwner => {
    const user = usersById.get(userId);
    return {
      email: user?.email ?? "",
      displayName: user?.displayName ?? "",
    };
  };

  // Lifetime totals summed from the per-model aggregates (exact, never capped).
  const totals = models.reduce(
    (acc, model) => ({
      calls: acc.calls + model.count,
      totalTokens: acc.totalTokens + model.totalTokens,
      cost: acc.cost + model.cost,
    }),
    { calls: 0, totalTokens: 0, cost: 0 },
  );

  return {
    totals,
    keys: keys.map((row) => ({ ...row, ...ownerFor(row.userId) })),
    ips,
    models,
    recent: recent.map((row) => ({ ...row, ...ownerFor(row.userId) })),
  };
}
