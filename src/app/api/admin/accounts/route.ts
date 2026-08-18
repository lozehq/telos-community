import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getAccountsOverview } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET -> 统一账号中心:全部账号的聚合行(套餐+有效期、免费额度、周期用量、
 *        倍率、密钥数、IP/设备数、近 7 日用量),按 7 日消耗降序。
 *        变更操作(套餐/额度/倍率/封号)复用各自现有路由,这里只读。
 */
export async function GET() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  try {
    const accounts = await getAccountsOverview();
    return NextResponse.json({ accounts });
  } catch (error) {
    console.error("[admin/accounts] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}
