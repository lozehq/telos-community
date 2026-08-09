import { authenticateApiRequest } from "@/lib/api-auth";
import { proxyAndMeter } from "@/lib/upstream-proxy";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * OpenAI-compatible endpoint.
 * Set OPENAI_BASE_URL="https://<domain>/api/v1" + sk-telos key.
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: { message: "请求体不是合法 JSON" } },
      { status: 400 },
    );
  }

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
    model: auth.model,
    body,
    stream,
    incomingHeaders: request.headers,
    reservedCredits: auth.reservedCredits,
  });
}
