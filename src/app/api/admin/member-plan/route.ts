import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { listUsersForAdmin } from "@/lib/user-store";
import {
  getAccountPlanAssignment,
  getAccountPlanUsage,
  setAccountPlan,
  MEMBER_PLANS,
  type MemberPlanId,
} from "@/lib/member-plan-store";
import { getQuota } from "@/lib/quota-store";
import { notify } from "@/lib/notification-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  -> every account with its plan assignment (incl. 剩余天数), current
 *         window usage, free-quota snapshot, and ban state. Also returns the
 *         available plan catalog.
 * POST -> assign a plan to an account. Body: { userId, planId, durationDays? }
 *         durationDays > 0 = 到期自动回落 Free; 省略/0 = 永久.
 */
export async function GET() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  try {
    const users = await listUsersForAdmin();
    const accounts = await Promise.all(
      users.map(async (user) => {
        const [assignment, usage, quota] = await Promise.all([
                      getAccountPlanAssignment(user.id),
          getAccountPlanUsage(user.id),
          getQuota(user.id),
        ]);
        return {
          userId: user.id,
          email: user.email,
          displayName: user.displayName,
          isAdmin: user.role === "admin",
          banned: user.banned,
          planId: assignment.planId,
          planExpiresAt: assignment.expiresAt,
          planDaysRemaining: assignment.daysRemaining,
          planExpired: assignment.expired,
          quota: {
            limitCredits: quota.limitCredits,
            usedCredits: quota.usedCredits,
            remainingCredits: quota.remainingCredits,
          },
          windows: usage.windows,
        };
      }),
    );
    return NextResponse.json({ accounts, plans: MEMBER_PLANS });
  } catch (error) {
    console.error("[admin/member-plan] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}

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
    planId?: string;
    durationDays?: number | null;
  };

  const userId = typeof body.userId === "string" ? body.userId.trim() : "";
  const planId = typeof body.planId === "string" ? body.planId.trim() : "";
  if (!userId || !planId) {
    return NextResponse.json({ error: "缺少 userId 或 planId" }, { status: 400 });
  }
  if (!MEMBER_PLANS.some((plan) => plan.id === planId)) {
    return NextResponse.json({ error: "未知套餐" }, { status: 400 });
  }
  const durationDays =
    typeof body.durationDays === "number" &&
    Number.isFinite(body.durationDays) &&
    body.durationDays > 0
      ? Math.floor(body.durationDays)
      : null;

  try {
    const plan = await setAccountPlan(userId, planId as MemberPlanId, {
      durationDays,
    });
    // 站内通知:套餐变更对用户透明可见。
    await notify(userId, {
      type: "plan",
      title: "会员套餐已更新",
      body: `你的套餐已调整为「${plan.label}」${
        durationDays ? `,有效期 ${durationDays} 天,到期自动回落 Free` : "(永久)"
      }。`,
      href: "/account",
    });
    return NextResponse.json({ ok: true, plan, durationDays });
  } catch (error) {
    console.error("[admin/member-plan] POST failed", error);
    return NextResponse.json({ error: "保存失败" }, { status: 500 });
  }
}
