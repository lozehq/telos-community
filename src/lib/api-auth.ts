import { resolveApiKey } from "@/lib/api-key-store";
import { getModelConfig } from "@/lib/api-config-store";
import { reserveCredits } from "@/lib/quota-store";
import { estimateMaxCost } from "@/lib/pricing";
import { enforceRateLimit } from "@/lib/rate-limit";
import { isAdminUserById } from "@/lib/user-store";
import type { ModelConfig } from "@/data/api-models";

/**
 * Shared gate for the public proxy endpoints (/api/v1/*).
 * Extracts the sk-telos key from either `x-api-key` (Anthropic) or
 * `Authorization: Bearer` (OpenAI), validates it, applies a per-user rate
 * limit, resolves the requested model, and PRE-AUTHORIZES (holds) the request's
 * estimated max cost. The held amount is returned so the proxy can reconcile it
 * against the real usage once the response completes.
 */

export type ApiAuthSuccess = {
  ok: true;
  userId: string;
  keyId: string;
  keyPrefix: string;
  model: ModelConfig;
  reservedCredits: number;
};

export type ApiAuthFailure = {
  ok: false;
  status: number;
  message: string;
  retryAfterSeconds?: number;
};

/** Max relay calls per user per minute before a 429 is returned. */
const RELAY_RATE_LIMIT_PER_MINUTE = 120;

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
  body: Record<string, unknown>,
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

  // Admins operate and test the relay, so their keys are exempt from the
  // per-user rate limit. Everyone else is throttled BEFORE holding any credits,
  // so a rejected request never reserves quota.
  const callerIsAdmin = await isAdminUserById(lookup.userId);
  if (!callerIsAdmin) {
    // Fail closed: a store outage must not open an unlimited relay window,
    // which would allow unpaid usage and upstream cost overruns.
    const rateLimit = await enforceRateLimit({
      scope: "relay",
      identifier: lookup.userId,
      limit: RELAY_RATE_LIMIT_PER_MINUTE,
      windowSeconds: 60,
      failClosed: true,
    });
    if (!rateLimit.allowed) {
      return {
        ok: false,
        status: 429,
        message: `请求过于频繁，请 ${rateLimit.retryAfterSeconds}s 后重试`,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      };
    }
  }

  if (!modelId || typeof modelId !== "string") {
    return { ok: false, status: 400, message: "缺少 model 参数" };
  }

  const model = await getModelConfig(modelId);
  if (!model || !model.enabled) {
    return { ok: false, status: 404, message: `模型不可用：${modelId}` };
  }

  // Pre-authorize a conservative max cost. This bounds single-request overspend
  // and ensures a dropped/aborted stream cannot be consumed for free.
  const estimatedCost = estimateMaxCost(model, body);
  const reservation = await reserveCredits(lookup.userId, estimatedCost);
  if (!reservation.ok) {
    return { ok: false, status: 402, message: "额度不足，请联系管理员充值" };
  }

  return {
    ok: true,
    userId: lookup.userId,
    keyId: lookup.keyId,
    keyPrefix: lookup.keyPrefix,
    model,
    reservedCredits: reservation.reservedCredits,
  };
}
