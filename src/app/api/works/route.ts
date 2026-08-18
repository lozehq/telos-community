import { NextResponse } from "next/server";
import { createWorkSchema } from "@/lib/content-schemas";
import { createWork } from "@/lib/content-store";
import { getCurrentUser } from "@/lib/auth";
import {
  formatRelativeTimeLabel,
  getWorkItems,
} from "@/lib/community";
import { getDisplayNameInitial } from "@/lib/user-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";
import { enforceRateLimit, getClientIpFromHeaders } from "@/lib/rate-limit";

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const limitParam = Number(requestUrl.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 100)
      : 50;

    const works = await getWorkItems({ limit });
    return NextResponse.json({ works });
  } catch (error) {
    console.error("list works failed", error);
    return NextResponse.json({ error: "获取作品失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { error: "请先登录后再发布作品" },
        { status: 401 },
      );
    }

    // 发布作品限流:每用户 5 件/小时 + 每 IP 15 件/小时。
    const [workUserLimit, workIpLimit] = await Promise.all([
      enforceRateLimit({
        scope: "works",
        identifier: currentUser.id,
        limit: 5,
        windowSeconds: 3600,
      }),
      enforceRateLimit({
        scope: "works-ip",
        identifier: getClientIpFromHeaders(request.headers),
        limit: 15,
        windowSeconds: 3600,
      }),
    ]);
    if (!workUserLimit.allowed || !workIpLimit.allowed) {
      const retryAfter = Math.max(
        workUserLimit.retryAfterSeconds,
        workIpLimit.retryAfterSeconds,
      );
      return NextResponse.json(
        { error: `发布太频繁,请 ${Math.ceil(retryAfter / 60)} 分钟后再试` },
        { status: 429 },
      );
    }

    const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const parsedBody = createWorkSchema.safeParse(bodyResult.body);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? "作品内容无效",
        },
        { status: 400 },
      );
    }

    const createdWork = await createWork({
      authorId: currentUser.id,
      title: parsedBody.data.title,
      description: parsedBody.data.description,
      category: parsedBody.data.category,
    });

    return NextResponse.json(
      {
        work: {
          id: createdWork.id,
          title: createdWork.title,
          description: createdWork.description,
          authorId: currentUser.id,
          authorName: currentUser.displayName,
          authorInitial: getDisplayNameInitial(currentUser.displayName),
          isEarlyMember: currentUser.isEarlyMember,
          founderRank: currentUser.founderRank ?? null,
          category: createdWork.category,
          coverGradient: createdWork.coverGradient,
          likes: createdWork.likes,
          createdAt: createdWork.createdAt,
          createdAtLabel: formatRelativeTimeLabel(createdWork.createdAt),
        },
        message: "作品发布成功",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("create work failed", error);
    return NextResponse.json(
      { error: "发布作品失败，请稍后重试" },
      { status: 500 },
    );
  }
}
