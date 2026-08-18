import { NextResponse } from "next/server";
import { createPostSchema } from "@/lib/content-schemas";
import { createPost } from "@/lib/content-store";
import { getCurrentUser } from "@/lib/auth";
import {
  formatRelativeTimeLabel,
  getFeedPosts,
} from "@/lib/community";
import { getDisplayNameInitial } from "@/lib/user-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";
import { enforceRateLimit, getClientIpFromHeaders } from "@/lib/rate-limit";

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const categoryParam = requestUrl.searchParams.get("category") ?? "全部";
    const limitParam = Number(requestUrl.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 100)
      : 50;

    const allowedCategories = ["全部", "讨论", "作品", "教程", "提问"] as const;
    const category = allowedCategories.includes(
      categoryParam as (typeof allowedCategories)[number],
    )
      ? (categoryParam as (typeof allowedCategories)[number])
      : "全部";

    const posts = await getFeedPosts({ category, limit });
    return NextResponse.json({ posts });
  } catch (error) {
    console.error("list posts failed", error);
    return NextResponse.json({ error: "获取动态失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { error: "请先登录后再发帖" },
        { status: 401 },
      );
    }

    // 发帖限流:每用户 10 帖/小时 + 每 IP 30 帖/小时,防灌水刷屏。
    // 默认 fail-open(Redis 抖动不挡正常发帖),硬防护由账号体系与关联风控兜底。
    const [postUserLimit, postIpLimit] = await Promise.all([
      enforceRateLimit({
        scope: "posts",
        identifier: currentUser.id,
        limit: 10,
        windowSeconds: 3600,
      }),
      enforceRateLimit({
        scope: "posts-ip",
        identifier: getClientIpFromHeaders(request.headers),
        limit: 30,
        windowSeconds: 3600,
      }),
    ]);
    if (!postUserLimit.allowed || !postIpLimit.allowed) {
      const retryAfter = Math.max(
        postUserLimit.retryAfterSeconds,
        postIpLimit.retryAfterSeconds,
      );
      return NextResponse.json(
        { error: `发帖太频繁,请 ${Math.ceil(retryAfter / 60)} 分钟后再试` },
        { status: 429 },
      );
    }

    const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsedBody = createPostSchema.safeParse(bodyResult.body);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? "发帖内容无效",
        },
        { status: 400 },
      );
    }

    const createdPost = await createPost({
      authorId: currentUser.id,
      title: parsedBody.data.title,
      summary: parsedBody.data.summary,
      category: parsedBody.data.category,
      tags: Array.isArray(parsedBody.data.tags) ? parsedBody.data.tags : [],
    });

    return NextResponse.json(
      {
        post: {
          id: createdPost.id,
          title: createdPost.title,
          summary: createdPost.summary,
          authorId: currentUser.id,
          authorName: currentUser.displayName,
          authorInitial: getDisplayNameInitial(currentUser.displayName),
          isEarlyMember: currentUser.isEarlyMember,
          founderRank: currentUser.founderRank ?? null,
          tags: createdPost.tags,
          likes: createdPost.likes,
          comments: createdPost.comments,
          views: createdPost.views,
          publishedAt: createdPost.createdAt,
          publishedAtLabel: formatRelativeTimeLabel(createdPost.createdAt),
          category: createdPost.category,
        },
        message: "发帖成功",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("create post failed", error);
    return NextResponse.json({ error: "发帖失败，请稍后重试" }, { status: 500 });
  }
}
