import { NextResponse } from "next/server";
import { getEnabledModelConfigs } from "@/lib/api-config-store";
import { resolveApiKey, isModelAllowedByKey } from "@/lib/api-key-store";

export const runtime = "nodejs";

/** 从 x-api-key 或 Authorization: Bearer 提取密钥(与转发链路一致)。 */
function extractKey(headers: Headers): string | null {
  const xApiKey = headers.get("x-api-key");
  if (xApiKey && xApiKey.trim()) return xApiKey.trim();
  const auth = headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

/**
 * OpenAI-style model listing for API clients (e.g. Claude Code / SDKs that call
 * GET /v1/models). Returns enabled model ids only. When the request carries a
 * valid API key that has a model-access restriction, the list is filtered down
 * to the models that key is allowed to use — so a restricted key only *sees*
 * the models it can actually call.
 */
export async function GET(request: Request) {
  try {
    let models = await getEnabledModelConfigs();

    const rawKey = extractKey(request.headers);
    if (rawKey) {
      const lookup = await resolveApiKey(rawKey);
      if (!lookup) {
        return NextResponse.json(
          { error: { message: "API 密钥无效或已吊销" } },
          { status: 401 },
        );
      }
      if (lookup.modelAccess) {
        models = models.filter((model) =>
          isModelAllowedByKey(lookup.modelAccess, model.id),
        );
      }
    }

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
