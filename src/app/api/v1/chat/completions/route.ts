import { authenticateApiRequest } from "@/lib/api-auth";
import { proxyAndMeter } from "@/lib/upstream-proxy";
import { extractClientIp } from "@/lib/api-audit-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * OpenAI-compatible endpoint.
 * Set OPENAI_BASE_URL="https://<domain>/api/v1" + sk-telos key.
 */
export async function POST(request: Request) {
  const parsed = await readJsonBody(request, BODY_LIMITS.proxy);
  if (!parsed.ok) {
    return parsed.response;
  }
  const body = parsed.body;

  const modelId = typeof body.model === "string" ? body.model : undefined;
  const auth = await authenticateApiRequest(request.headers, modelId, body);
  if (!auth.ok) {
    return Response.json(
      { error: { message: auth.message } },
      {
        status: auth.status,
        headers: auth.retryAfterSeconds
          ? { "Retry-After": String(auth.retryAfterSeconds) }
          : undefined,
      },
    );
  }

  const stream = body.stream === true;
  return proxyAndMeter({
    endpoint: "openai",
    userId: auth.userId,
    keyId: auth.keyId,
    keyPrefix: auth.keyPrefix,
    ip: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent") ?? "",
    model: auth.model,
    body,
    stream,
    incomingHeaders: request.headers,
    reservedCredits: auth.reservedCredits,
    reservedPaid: auth.reservedPaid,
    usageRate: auth.usageRate,
  });
}
