import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getAccountDetail } from "@/lib/admin";
import { adminResetPassword, setUserPaid } from "@/lib/user-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET -> 单账号详情抽屉:聚合行 + 密钥明细 + 最近 IP + 设备指纹 +
 *        近 10 条调用审计 + 风险摘要。
 * POST -> 账号级动作。当前支持:
 *         { action: "resetPassword" } 重置密码,明文仅返回一次。
 *         (套餐/额度/倍率/封号走各自现有路由,保持单一事实源。)
 */
export async function GET(_request: Request, context: RouteContext) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const { id } = await context.params;
  try {
    const detail = await getAccountDetail(id);
    if (!detail) {
      return NextResponse.json({ error: "账号不存在" }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (error) {
    console.error("[admin/accounts/[id]] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}

export async function POST(request: Request, context: RouteContext) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const { id } = await context.params;
  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as { action?: string };

  if (body.action === "resetPassword") {
    try {
      const newPassword = await adminResetPassword(id);
      if (!newPassword) {
        return NextResponse.json({ error: "账号不存在" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, newPassword });
    } catch (error) {
      console.error("[admin/accounts/[id]] resetPassword failed", error);
      return NextResponse.json({ error: "重置失败" }, { status: 500 });
    }
  }

  if (body.action === "setPaid") {
    const paid = (body as { paid?: unknown }).paid === true;
    try {
      const updated = await setUserPaid(id, paid);
      if (!updated) {
        return NextResponse.json({ error: "账号不存在" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, paid });
    } catch (error) {
      console.error("[admin/accounts/[id]] setPaid failed", error);
      return NextResponse.json({ error: "操作失败" }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "未知操作" }, { status: 400 });
}
