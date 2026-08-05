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
