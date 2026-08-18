import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { listUserRecords } from "@/lib/redemption-store";
import { getQuota } from "@/lib/quota-store";
import { getUnlimitedUntil } from "@/lib/unlimited-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/redeem/mine — 我的兑换记录 + 当前生效的额度包 + 无限体验状态。
 * 只返回调用者本人的数据。
 */
export async function GET() {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  try {
    const [records, quota, unlimitedUntil] = await Promise.all([
      listUserRecords(currentUser.id),
      getQuota(currentUser.id),
      getUnlimitedUntil(currentUser.id),
    ]);
    return NextResponse.json({
      records,
      grants: quota.grants,
      unlimitedUntil: unlimitedUntil > Date.now() ? unlimitedUntil : null,
    });
  } catch (error) {
    console.error("[api/redeem/mine] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}
