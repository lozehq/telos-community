import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getQuota, setUserQuotaLimit } from "@/lib/quota-store";
import { notify } from "@/lib/notification-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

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

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as {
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
    // 站内通知:额度调整对用户透明可见。
    await notify(body.userId, {
      type: "quota",
      title: "免费额度已调整",
      body: `管理员已将你的免费额度上限调整为 ${body.limitCredits} credits,当前剩余 ${Math.round(quota.remainingCredits)}。`,
      href: "/account",
    });
    return NextResponse.json({ ok: true, quota });
  } catch (error) {
    console.error("[admin/quota] POST failed", error);
    return NextResponse.json({ error: "更新失败" }, { status: 500 });
  }
}
