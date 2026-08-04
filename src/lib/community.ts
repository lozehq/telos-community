import type {
  CommunityPostRecord,
  CommunityWorkRecord,
} from "@/lib/content-types";
import {
  countPosts,
  countPostsCreatedSince,
  countWorks,
  listPosts,
  listWorks,
} from "@/lib/content-store";
import type { PublicMemberProfile } from "@/lib/user-store";
import {
  countEarlyMembers,
  countUsers,
  findUsersByIds,
  getDisplayNameInitial,
  getFounderRanksByUserIds,
  listEarlyMembers,
} from "@/lib/user-store";

export type FeedPostView = {
  id: string;
  title: string;
  summary: string;
  authorId: string;
  authorName: string;
  authorInitial: string;
  isEarlyMember: boolean;
  /** 1-based founder rank; null if author is not an early member */
  founderRank: number | null;
  tags: string[];
  likes: number;
  comments: number;
  views: number;
  publishedAt: string;
  publishedAtLabel: string;
  category: CommunityPostRecord["category"];
};

export type WorkItemView = {
  id: string;
  title: string;
  description: string;
  authorId: string;
  authorName: string;
  authorInitial: string;
  isEarlyMember: boolean;
  founderRank: number | null;
  category: CommunityWorkRecord["category"];
  coverGradient: string;
  likes: number;
  createdAt: string;
  createdAtLabel: string;
};

export type CommunityStatView = {
  id: string;
  label: string;
  value: string;
  hint: string;
};

export type EarlyMemberView = PublicMemberProfile & {
  initial: string;
  accentColor: string;
};

const MEMBER_ACCENT_COLORS = [
  "bg-violet-100 text-violet-700",
  "bg-sky-100 text-sky-700",
  "bg-emerald-100 text-emerald-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-fuchsia-100 text-fuchsia-700",
  "bg-cyan-100 text-cyan-700",
  "bg-lime-100 text-lime-700",
] as const;

export function formatRelativeTimeLabel(
  isoTimestamp: string,
  referenceDate = new Date(),
): string {
  const targetTimestamp = new Date(isoTimestamp).getTime();
  if (Number.isNaN(targetTimestamp)) {
    return "刚刚";
  }

  const elapsedMilliseconds = Math.max(
    0,
    referenceDate.getTime() - targetTimestamp,
  );
  const elapsedMinutes = Math.floor(elapsedMilliseconds / (60 * 1000));
  if (elapsedMinutes < 1) {
    return "刚刚";
  }
  if (elapsedMinutes < 60) {
    return `${elapsedMinutes} 分钟前`;
  }

  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) {
    return `${elapsedHours} 小时前`;
  }

  const elapsedDays = Math.floor(elapsedHours / 24);
  if (elapsedDays < 7) {
    return `${elapsedDays} 天前`;
  }

  return new Date(isoTimestamp).toLocaleDateString("zh-CN", {
    month: "numeric",
    day: "numeric",
  });
}

function pickMemberAccentColor(seedText: string): string {
  let hashValue = 0;
  for (let index = 0; index < seedText.length; index += 1) {
    hashValue = (hashValue + seedText.charCodeAt(index) * (index + 1)) % 997;
  }
  return MEMBER_ACCENT_COLORS[hashValue % MEMBER_ACCENT_COLORS.length];
}

function toFeedPostView(
  post: CommunityPostRecord,
  authorName: string,
  isEarlyMember: boolean,
  founderRank: number | null,
): FeedPostView {
  return {
    id: post.id,
    title: post.title,
    summary: post.summary,
    authorId: post.authorId,
    authorName,
    authorInitial: getDisplayNameInitial(authorName),
    isEarlyMember,
    founderRank: isEarlyMember ? founderRank : null,
    tags: post.tags,
    likes: post.likes,
    comments: post.comments,
    views: post.views,
    publishedAt: post.createdAt,
    publishedAtLabel: formatRelativeTimeLabel(post.createdAt),
    category: post.category,
  };
}

function toWorkItemView(
  work: CommunityWorkRecord,
  authorName: string,
  isEarlyMember: boolean,
  founderRank: number | null,
): WorkItemView {
  return {
    id: work.id,
    title: work.title,
    description: work.description,
    authorId: work.authorId,
    authorName,
    authorInitial: getDisplayNameInitial(authorName),
    isEarlyMember,
    founderRank: isEarlyMember ? founderRank : null,
    category: work.category,
    coverGradient: work.coverGradient,
    likes: work.likes,
    createdAt: work.createdAt,
    createdAtLabel: formatRelativeTimeLabel(work.createdAt),
  };
}

export async function getFeedPosts(options?: {
  category?: CommunityPostRecord["category"] | "全部";
  limit?: number;
}): Promise<FeedPostView[]> {
  const posts = await listPosts(options);
  const authorIds = posts.map((post) => post.authorId);
  const [authorsById, founderRanksByUserId] = await Promise.all([
    findUsersByIds(authorIds),
    getFounderRanksByUserIds(authorIds),
  ]);

  return posts.map((post) => {
    const author = authorsById.get(post.authorId);
    const isEarlyMember = Boolean(author?.isEarlyMember);
    return toFeedPostView(
      post,
      author?.displayName ?? "已注销用户",
      isEarlyMember,
      isEarlyMember ? (founderRanksByUserId.get(post.authorId) ?? null) : null,
    );
  });
}

export async function getWorkItems(options?: {
  limit?: number;
}): Promise<WorkItemView[]> {
  const works = await listWorks(options);
  const authorIds = works.map((work) => work.authorId);
  const [authorsById, founderRanksByUserId] = await Promise.all([
    findUsersByIds(authorIds),
    getFounderRanksByUserIds(authorIds),
  ]);

  return works.map((work) => {
    const author = authorsById.get(work.authorId);
    const isEarlyMember = Boolean(author?.isEarlyMember);
    return toWorkItemView(
      work,
      author?.displayName ?? "已注销用户",
      isEarlyMember,
      isEarlyMember ? (founderRanksByUserId.get(work.authorId) ?? null) : null,
    );
  });
}

export async function getEarlyMemberViews(options?: {
  limit?: number;
}): Promise<EarlyMemberView[]> {
  const earlyMembers = await listEarlyMembers(options);
  return earlyMembers.map((member) => ({
    ...member,
    initial: getDisplayNameInitial(member.displayName),
    accentColor: pickMemberAccentColor(member.id || member.displayName),
  }));
}

export async function getCommunityStats(): Promise<CommunityStatView[]> {
  const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [
    earlyMemberCount,
    totalUserCount,
    weeklyPostCount,
    totalPostCount,
    totalWorkCount,
  ] = await Promise.all([
    countEarlyMembers(),
    countUsers(),
    countPostsCreatedSince(oneWeekAgo),
    countPosts(),
    countWorks(),
  ]);

  const activeTopicEstimate = Math.max(
    1,
    Math.min(12, Math.ceil(totalPostCount / 2) + Math.ceil(totalWorkCount / 3)),
  );

  return [
    {
      id: "stat-members",
      label: "Founders",
      value: String(earlyMemberCount),
      hint: totalUserCount > 0 ? `注册 ${totalUserCount}` : "共建中",
    },
    {
      id: "stat-posts",
      label: "本周讨论",
      value: String(weeklyPostCount),
      hint: totalPostCount > 0 ? `累计 ${totalPostCount}` : "持续更新",
    },
    {
      id: "stat-works",
      label: "精选作品",
      value: String(totalWorkCount),
      hint: "灵感集",
    },
    {
      id: "stat-topics",
      label: "活跃话题",
      value: String(activeTopicEstimate),
      hint: "可参与",
    },
  ];
}
