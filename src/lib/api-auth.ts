import { resolveApiKey } from "@/lib/api-key-store";
import { getModelConfig } from "@/lib/api-config-store";
import { hasRemainingCredits } from "@/lib/quota-store";
import type { ModelConfig } from "@/data/api-models";

/**
 * Shared gate for the public proxy endpoints (/api/v1/*).
 * Extracts the sk-telos key from either `x-api-key` (Anthropic) or
 * `Authorization: Bearer` (OpenAI), validates it, checks quota, and resolves
 * the requested model config.
 */

export type ApiAuthSuccess = {
  ok: true;
  userId: string;
  model: ModelConfig;
};

export type ApiAuthFailure = {
  ok: false;
  status: number;
  message: string;
};

export function extractBearerKey(headers: Headers): string | null {
  const xApiKey = headers.get("x-api-key");
  if (xApiKey && xApiKey.trim()) return xApiKey.trim();

  const auth = headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

export async function authenticateApiRequest(
  headers: Headers,
  modelId: string | undefined,
): Promise<ApiAuthSuccess | ApiAuthFailure> {
  const rawKey = extractBearerKey(headers);
  if (!rawKey) {
    return {
      ok: false,
      status: 401,
      message: "缺少 API 密钥（x-api-key 或 Authorization: Bearer）",
    };
  }

  const lookup = await resolveApiKey(rawKey);
  if (!lookup) {
    return { ok: false, status: 401, message: "API 密钥无效或已吊销" };
  }

  if (!modelId || typeof modelId !== "string") {
    return { ok: false, status: 400, message: "缺少 model 参数" };
  }

  const model = await getModelConfig(modelId);
  if (!model || !model.enabled) {
    return { ok: false, status: 404, message: `模型不可用：${modelId}` };
  }

  const hasCredits = await hasRemainingCredits(lookup.userId);
  if (!hasCredits) {
    return { ok: false, status: 402, message: "额度不足，请联系管理员充值" };
  }

  return { ok: true, userId: lookup.userId, model };
}
