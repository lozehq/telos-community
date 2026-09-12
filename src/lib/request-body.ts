/**
 * Shared request-body size guard for API routes.
 *
 * Prevents abuse via oversized payloads (memory exhaustion, inflated upstream
 * token costs from huge prompts). Uses the Content-Length header when present
 * (cheap, no body read), then enforces the limit again while parsing.
 */

/** Default limits in bytes. */
export const BODY_LIMITS = {
  /**
   * AI proxy endpoints: prompts + context can be large but not unbounded.
   * 2026-09-10: 2 MB was too small for real agent sessions — Kimi-K3 requests
   * with ~200 messages + tool schemas measured at ~1.5 MB of text alone, and
   * multimodal (base64 image) turns go well beyond that. Kept below nginx's
   * `client_max_body_size 25m` so this readable error, not nginx's HTML 413,
   * is what clients see.
   */
  proxy: 5 * 1024 * 1024, // 5 MB
  // 2026-09-12: 20 MB → 5 MB。审计实测最大真实成功请求约 3.5 MB
  // (91 万输入 token),5 MB 覆盖全部已观测正常流量,只砍滥用尾巴。
  /** Auth and content creation: small JSON payloads. */
  standard: 100 * 1024, // 100 KB
  /** Admin config updates: model lists can be moderately large. */
  admin: 256 * 1024, // 256 KB
} as const;

export type BodyLimitResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: Response };

/**
 * Read and parse a JSON request body with a size cap.
 *
 * Returns `{ ok: true, body }` on success, or `{ ok: false, response }` with a
 * ready-to-return 413/400 Response on failure.
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<BodyLimitResult> {
  // Fast path: reject by Content-Length without reading the body.
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        response: Response.json(
          { error: { message: `请求体过大，上限 ${Math.round(maxBytes / 1024)}KB` } },
          { status: 413 },
        ),
      };
    }
  }

  // Read the raw text so we can enforce the limit even when Content-Length
  // is absent or lied (chunked transfer encoding).
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: Response.json(
        { error: { message: "读取请求体失败" } },
        { status: 400 },
      ),
    };
  }

  if (rawText.length > maxBytes) {
    return {
      ok: false,
      response: Response.json(
        { error: { message: `请求体过大，上限 ${Math.round(maxBytes / 1024)}KB` } },
        { status: 413 },
      ),
    };
  }

  try {
    const body = JSON.parse(rawText) as Record<string, unknown>;
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      response: Response.json(
        { error: { message: "请求体不是合法 JSON" } },
        { status: 400 },
      ),
    };
  }
}
