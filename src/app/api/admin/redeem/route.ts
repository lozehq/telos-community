import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import {
  createRedemptionCodes,
  getRedemptionStats,
  listGlobalRecords,
  listRedemptionCodes,
  validateCodeInput,
  type CreateCodeInput,
} from "@/lib/redemption-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  -> 兑换码列表(含已兑次数)+ 最近兑换记录 + 头部统计。
 * POST -> 创建兑换码(支持批量与自定义码)。Body 见 CreateCodeInput。
 */
export async function GET() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  try {
    const [codes, records, stats] = await Promise.all([
      listRedemptionCodes(),
      listGlobalRecords(200),
      getRedemptionStats(),
    ]);
    return NextResponse.json({ codes, records, stats });
  } catch (error) {
    console.error("[admin/redeem] GET failed", error);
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
  const body = bodyResult.body;

  const input: CreateCodeInput = {
    kind:
      body.kind === "credits" || body.kind === "plan" || body.kind === "unlimited"
        ? body.kind
        : ("credits" as const),
    credits: typeof body.credits === "number" ? body.credits : undefined,
    creditTtlSeconds:
      typeof body.creditTtlSeconds === "number" ? body.creditTtlSeconds : null,
    creditCategory: body.creditCategory === "paid" ? "paid" : "free",
    planId: typeof body.planId === "string" ? body.planId : undefined,
    planDays: typeof body.planDays === "number" ? body.planDays : null,
    unlimitedSeconds:
      typeof body.unlimitedSeconds === "number" ? body.unlimitedSeconds : undefined,
    maxRedemptions:
      typeof body.maxRedemptions === "number" ? body.maxRedemptions : 1,
    perUserLimit: typeof body.perUserLimit === "number" ? body.perUserLimit : 1,
    codeTtlSeconds:
      typeof body.codeTtlSeconds === "number" ? body.codeTtlSeconds : null,
    note: typeof body.note === "string" ? body.note : "",
    prefix: typeof body.prefix === "string" ? body.prefix : undefined,
    exactCode: typeof body.exactCode === "string" ? body.exactCode : undefined,
    count: typeof body.count === "number" ? body.count : 1,
    createdBy: admin.email,
  };

  const validationError = validateCodeInput(input);
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }

  try {
    const codes = await createRedemptionCodes(input);
    return NextResponse.json({ ok: true, codes });
  } catch (error) {
    const message = error instanceof Error ? error.message : "创建失败";
    console.error("[admin/redeem] POST failed", error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
