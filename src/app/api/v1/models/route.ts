import { NextResponse } from "next/server";
import { getEnabledModelConfigs } from "@/lib/api-config-store";

export const runtime = "nodejs";

/**
 * OpenAI-style model listing for API clients (e.g. Claude Code / SDKs that call
 * GET /v1/models). Returns enabled model ids only.
 */
export async function GET() {
  try {
    const models = await getEnabledModelConfigs();
    return NextResponse.json({
      object: "list",
      data: models.map((model) => ({
        id: model.id,
        object: "model",
        created: 0,
        owned_by: model.provider,
        display_name: model.label,
        max_tokens: model.contextWindow,
      })),
    });
  } catch (error) {
    console.error("[api/v1/models] failed", error);
    return NextResponse.json({ error: "获取模型失败" }, { status: 500 });
  }
}
