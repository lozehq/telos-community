import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getQuota, setUserQuotaLimit } from "@/lib/quota-store";

export const runtime = "nodejs";

/**
 * POST -> set a user's total credit limit (admin only).
 * body: { userId: string, limitCredits: number }
 */
export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    userId?: string;
    limitCredits?: number;
  };

  if (!body.userId || typeof body.limitCredits !== "number") {
    return NextResponse.json(
      { error: "缺少 userId 或 limitCredits" },
      { status: 400 },
    );
  }

  try {
    await setUserQuotaLimit(body.userId, body.limitCredits);
    const quota = await getQuota(body.userId);
    return NextResponse.json({ ok: true, quota });
  } catch (error) {
    console.error("[admin/quota] POST failed", error);
    return NextResponse.json({ error: "更新失败" }, { status: 500 });
  }
}
