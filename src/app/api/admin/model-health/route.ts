import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { checkAllModels, checkSingleModel } from "@/lib/model-health";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Manual model health probe trigger for admins.
 * POST {}            -> probe ALL enabled models (fallback for Hobby cron limits)
 * POST { modelId }   -> probe just one model (per-row ⚡ 测速 in the pricing
 *                       matrix; result is persisted to the health cache).
 */
export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  let modelId: string | null = null;
  // Body is optional; an empty body means "check all".
  try {
    const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
    if (bodyResult.ok) {
      const body = bodyResult.body as { modelId?: string };
      if (typeof body.modelId === "string" && body.modelId.trim()) {
        modelId = body.modelId.trim();
      }
    }
  } catch {
    // no/invalid body -> check all
  }

  try {
    if (modelId) {
      const health = await checkSingleModel(modelId);
      return NextResponse.json({ ok: true, modelId, health });
    }
    const summary = await checkAllModels();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[admin/model-health] failed", error);
    return NextResponse.json({ error: "检测失败" }, { status: 500 });
  }
}
