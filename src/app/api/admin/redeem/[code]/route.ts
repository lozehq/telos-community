import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import {
  deleteRedemptionCode,
  getRedemptionCode,
  listCodeRecords,
  setRedemptionCodeStatus,
} from "@/lib/redemption-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };

/**
 * GET    -> 单个码详情 + 它的兑换记录(谁兑的、什么时候、IP)。
 * PATCH  -> 启用/停用。Body: { status: "active" | "disabled" }
 * DELETE -> 删除(仅允许从未被兑换的码;有记录的应停用)。
 */
export async function GET(_request: Request, context: RouteContext) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }
  const { code: rawCode } = await context.params;
  try {
    const [code, records] = await Promise.all([
      getRedemptionCode(rawCode),
      listCodeRecords(rawCode),
    ]);
    if (!code) {
      return NextResponse.json({ error: "兑换码不存在" }, { status: 404 });
    }
    return NextResponse.json({ code, records });
  } catch (error) {
    console.error("[admin/redeem/code] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }
  const { code: rawCode } = await context.params;

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const status = bodyResult.body.status;
  if (status !== "active" && status !== "disabled") {
    return NextResponse.json({ error: "非法状态" }, { status: 400 });
  }

  try {
    const ok = await setRedemptionCodeStatus(rawCode, status);
    if (!ok) {
      return NextResponse.json({ error: "兑换码不存在" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, status });
  } catch (error) {
    console.error("[admin/redeem/code] PATCH failed", error);
    return NextResponse.json({ error: "操作失败" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }
  const { code: rawCode } = await context.params;
  try {
    const result = await deleteRedemptionCode(rawCode);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[admin/redeem/code] DELETE failed", error);
    return NextResponse.json({ error: "删除失败" }, { status: 500 });
  }
}
