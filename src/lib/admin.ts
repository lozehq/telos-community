import {
  countEarlyMembers,
  countUsers,
  countUsersCreatedSince,
  listUsersForAdmin,
  type AdminUserListItem,
} from "@/lib/user-store";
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
