import { NextResponse } from "next/server";
import { getEarlyMemberViews } from "@/lib/community";
import { countEarlyMembers } from "@/lib/user-store";

export async function GET(request: Request) {
  try {
    const requestUrl = new URL(request.url);
    const limitParam = Number(requestUrl.searchParams.get("limit") ?? "24");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 100)
      : 24;

    const [members, total] = await Promise.all([
      getEarlyMemberViews({ limit }),
      countEarlyMembers(),
    ]);

    return NextResponse.json({ members, total });
  } catch (error) {
    console.error("list early members failed", error);
    return NextResponse.json(
      { error: "获取 Founder 列表失败" },
      { status: 500 },
    );
  }
}
