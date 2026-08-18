import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { revokeRedemption } from "@/lib/redemption-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/redeem/revoke — 撤销一笔兑换。
 * Body: { recordId: string, mode?: "unused" | "full", note?: string }
 * - unused(默认):额度只收回未消耗部分;
 * - full:全额追回,已消耗部分转为欠费(用于明确滥用)。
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
  const recordId =
    typeof bodyResult.body.recordId === "string"
      ? bodyResult.body.recordId.trim()
      : "";
  if (!recordId) {
    return NextResponse.json({ error: "缺少 recordId" }, { status: 400 });
  }
  const mode = bodyResult.body.mode === "full" ? "full" : "unused";
  const note =
    typeof bodyResult.body.note === "string"
      ? bodyResult.body.note.slice(0, 100)
      : undefined;

  try {
    const result = await revokeRedemption({
      recordId,
      revokedBy: admin.email,
      mode,
      note,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({ ok: true, detail: result.detail });
  } catch (error) {
    console.error("[admin/redeem/revoke] POST failed", error);
    return NextResponse.json({ error: "撤销失败" }, { status: 500 });
  }
}
