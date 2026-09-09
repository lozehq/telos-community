import type { ModelConfig } from "@/data/api-models";
import { getUpstreamConfig } from "@/lib/api-config-store";
import { withUpstreamDispatcher } from "@/lib/upstream-dispatcher";
import { computeCost, type TokenUsage } from "@/lib/pricing";
import { detectClientApp } from "@/lib/api-audit-store";
import {
  settleReservation,
  type SettlementOutcome,
  type UsageLogEntry,
} from "@/lib/quota-store";

/**
 * Transparent pass-through proxy to the upstream relay + token metering.
 *
 * The upstream is both Anthropic (/v1/messages) and OpenAI
 * (/v1/chat/completions) compatible, so we forward the body unchanged and only
 * swap the auth header + inject OpenAI `stream_options.include_usage` so usage
 * is reported on streamed responses.
 *
 * Callers pass `reservedCredits` (the pre-authorized hold from api-auth); every
 * exit path here reconciles that hold via {@link settleReservation} so a hold
 * is never leaked (which would silently overcharge the user).
 */

export type ProxyEndpoint = "anthropic" | "openai";

/** Who/where a call came from, for the admin audit trail. */
type AuditContext = {
  keyId: string;
  keyPrefix: string;
  ip: string;
  /** 客户端应用名(User-Agent 识别)。 */
  app?: string;
};

type UsageAccumulator = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
};

function emptyUsage(): UsageAccumulator {
  return { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
}

function zeroUsageEntry(
  model: ModelConfig,
  endpoint: ProxyEndpoint,
  audit: AuditContext,
  meta?: { status?: number; latencyMs?: number; error?: string },
): UsageLogEntry {
  return {
    ts: Date.now(),
    model: model.id,
    endpoint,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cachedTokens: 0,
    cost: 0,
    keyId: audit.keyId,
    keyPrefix: audit.keyPrefix,
    app: audit.app,
    ip: audit.ip,
    status: meta?.status,
    latencyMs: meta?.latencyMs,
    error: meta?.error,
  };
}

/** 从上游错误响应体里摘录人类可读的错误信息(排障用,截断防超长)。 */
function extractUpstreamError(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string; type?: string };
      message?: string;
    };
    const message = parsed.error?.message ?? parsed.message;
    if (typeof message === "string" && message.trim()) {
      return message.trim().slice(0, 300);
    }
  } catch {
    // non-JSON body
  }
  return raw.trim().slice(0, 300) || "unknown upstream error";
}

/** Update the accumulator from one parsed SSE/JSON object (both formats). */
function absorbUsage(
  acc: UsageAccumulator,
  obj: unknown,
  endpoint: ProxyEndpoint,
): void {
  if (!obj || typeof obj !== "object") return;
  const record = obj as Record<string, unknown>;

  if (endpoint === "anthropic") {
    if (record.type === "message_start") {
      const message = record.message as
        | { usage?: Record<string, number> }
        | undefined;
      const usage = message?.usage;
      if (usage) {
        acc.inputTokens = usage.input_tokens ?? acc.inputTokens;
        acc.cachedTokens += usage.cache_read_input_tokens ?? 0;
        acc.cachedTokens += usage.cache_creation_input_tokens ?? 0;
      }
    }
    if (record.type === "message_delta") {
      const usage = record.usage as Record<string, number> | undefined;
      if (usage) {
        acc.outputTokens = usage.output_tokens ?? acc.outputTokens;
      }
    }
    // Non-stream Anthropic response
    const topUsage = record.usage as Record<string, number> | undefined;
    if (topUsage && record.type === "message") {
      acc.inputTokens = topUsage.input_tokens ?? acc.inputTokens;
      acc.outputTokens = topUsage.output_tokens ?? acc.outputTokens;
      acc.cachedTokens += topUsage.cache_read_input_tokens ?? 0;
      // Cache WRITES are billed too — keep parity with the streaming path
      // (message_start), which absorbs cache_creation_input_tokens.
      acc.cachedTokens += topUsage.cache_creation_input_tokens ?? 0;
    }
  } else {
    const usage = record.usage as Record<string, number> | undefined;
    if (usage) {
      // OpenAI spec: prompt_tokens INCLUDES cached tokens
      // (prompt_tokens_details.cached_tokens). Split them out so cached tokens
      // are billed at the cache rate instead of the full input rate, and so
      // the token totals stay exact either way.
      const details = usage.prompt_tokens_details as
        | { cached_tokens?: number }
        | undefined;
      const cached =
        typeof details?.cached_tokens === "number" ? details.cached_tokens : 0;
      if (typeof usage.prompt_tokens === "number") {
        acc.inputTokens = Math.max(0, usage.prompt_tokens - cached);
        acc.cachedTokens = cached;
      }
      acc.outputTokens = usage.completion_tokens ?? acc.outputTokens;
    }
  }
}

/** True once we have real token counts (or the model is billed per-request). */
function isMetered(model: ModelConfig, usage: UsageAccumulator): boolean {
  if (model.billing === "request") return true;
  return usage.inputTokens > 0 || usage.outputTokens > 0;
}

/**
 * 深度剥离请求体里的缓存提示:Anthropic 的 cache_control 标记(messages /
 * system / tools 任意层级)与 OpenAI 的 prompt_cache_key 路由键。
 * 用于「缓存省钱」被管理员关闭的模型 —— 上游不再产生缓存读写,平台也就
 * 不会反贴 cache 写入费(Anthropic 写入价为输入价 1.25 倍)。
 */
function stripCacheHints(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripCacheHints);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (
        key === "cache_control" ||
        key === "prompt_cache_key" ||
        key === "promptCacheKey"
      ) {
        continue;
      }
      out[key] = stripCacheHints(child);
    }
    return out;
  }
  return value;
}

function buildUpstreamRequest(
  endpoint: ProxyEndpoint,
  baseUrl: string,
  apiKey: string,
  body: Record<string, unknown>,
  incomingHeaders: Headers,
): { url: string; init: RequestInit } {
  if (endpoint === "anthropic") {
    return {
      url: `${baseUrl}/v1/messages`,
      init: {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version":
            incomingHeaders.get("anthropic-version") || "2023-06-01",
        },
        body: JSON.stringify(body),
      },
    };
  }
  return {
    url: `${baseUrl}/v1/chat/completions`,
    init: {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    },
  };
}

async function finalizeUsage(options: {
  userId: string;
  model: ModelConfig;
  endpoint: ProxyEndpoint;
  usage: UsageAccumulator;
  reservedCredits: number;
  reservedPaid?: number;
  outcome: SettlementOutcome;
  audit: AuditContext;
  usageRate: number;
  /** 排障元数据:上游状态码 / 总耗时 / 首字耗时 / 错误摘要。 */
  meta?: {
    status?: number;
    latencyMs?: number;
    ttftMs?: number;
    error?: string;
  };
}): Promise<void> {
  const { userId, model, endpoint, usage, reservedCredits, outcome, audit } =
    options;
  const reservedPaid = options.reservedPaid ?? 0;
  const tokenUsage: TokenUsage = {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cachedTokens: usage.cachedTokens,
  };
  // Apply the effective usage-rate multiplier on top of the listed price.
  const rate =
    Number.isFinite(options.usageRate) && options.usageRate > 0
      ? options.usageRate
      : 1;
  const cost = computeCost(model, tokenUsage) * rate;
  // 结算时价格里实际包含的平台倍率(挂牌价 ÷ 基准价);它与账号/密钥倍率的
  // 乘积就是这次调用相对官方基准价的真实总倍率。
  const priceMultiplier =
    model.baseInputPrice &&
    model.baseInputPrice > 0 &&
    typeof model.inputPrice === "number"
      ? Number((model.inputPrice / model.baseInputPrice).toFixed(4))
      : undefined;
  // totalTokens = ALL tokens processed, including cache read/creation. This is
  // the volume users see in tools like Claude Code; billing is unaffected
  // because computeCost prices input/output/cache components separately.
  const totalTokens =
    usage.inputTokens + usage.outputTokens + usage.cachedTokens;
  await settleReservation(
    userId,
    reservedCredits,
    {
      ts: Date.now(),
      model: model.id,
      endpoint,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens,
      cachedTokens: usage.cachedTokens,
      cost,
      keyId: audit.keyId,
      keyPrefix: audit.keyPrefix,
      ip: audit.ip,
      app: audit.app,
      usageRate: rate,
      priceMultiplier,
      status: options.meta?.status,
      latencyMs: options.meta?.latencyMs,
      ttftMs: options.meta?.ttftMs,
      error: options.meta?.error,
    },
    outcome,
    reservedPaid,
  );
}

/**
 * Forward the request to the upstream and meter token usage.
 * Supports both streaming (SSE) and non-streaming responses.
 */
export async function proxyAndMeter(options: {
  endpoint: ProxyEndpoint;
  userId: string;
  keyId: string;
  keyPrefix: string;
  ip: string;
  /** 客户端 User-Agent(审计识别调用方应用)。 */
  userAgent?: string;
  model: ModelConfig;
  body: Record<string, unknown>;
  stream: boolean;
  incomingHeaders: Headers;
  reservedCredits: number;
  reservedPaid?: number;
  usageRate?: number;
}): Promise<Response> {
  const { endpoint, userId, model, stream, incomingHeaders, reservedCredits } =
    options;
  const reservedPaid = options.reservedPaid ?? 0;
  const usageRate =
    typeof options.usageRate === "number" &&
    Number.isFinite(options.usageRate) &&
    options.usageRate > 0
      ? options.usageRate
      : 1;
  const audit: AuditContext = {
    keyId: options.keyId,
    keyPrefix: options.keyPrefix,
    ip: options.ip,
    app: detectClientApp(options.userAgent),
  };
  // Load the upstream config defensively: a throw here (e.g. a transient
  // store error with the Upstash REST backend) would escape BEFORE any
  // settlement, leaking the pre-authorized hold into the user's used credits.
  const upstreamConfig = await getUpstreamConfig().catch((error) => {
    console.error("[proxy] upstream config load failed", error);
    return null;
  });
  const startedAt = Date.now();

  if (upstreamConfig === null) {
    // Config unreadable → nothing was sent upstream → refund the entire hold.
    await settleReservation(
      userId,
      reservedCredits,
      zeroUsageEntry(model, endpoint, audit, {
        status: 503,
        latencyMs: 0,
        error: "upstream_config_load_failed",
      }),
      "failed",
      reservedPaid,
    );
    return Response.json(
      { error: { message: "上游配置暂时不可用，请稍后重试" } },
      { status: 503 },
    );
  }
  const { baseUrl, apiKey } = upstreamConfig;

  if (!baseUrl || !apiKey) {
    // Never sent upstream → refund the entire hold.
    await settleReservation(
      userId,
      reservedCredits,
      zeroUsageEntry(model, endpoint, audit, {
        status: 503,
        latencyMs: 0,
        error: "upstream_not_configured",
      }),
      "failed",
      reservedPaid,
    );
    return Response.json(
      { error: { message: "上游 API 未配置，请联系管理员" } },
      { status: 503 },
    );
  }

  // 缓存省钱关闭的模型:剥离缓存标记,上游按全量输入处理(计费侧同步按
  // 输入价计缓存 token,见 pricing.computeCost)。
  const body: Record<string, unknown> =
    model.cacheEnabled === false
      ? (stripCacheHints(options.body) as Record<string, unknown>)
      : { ...options.body };
  // For OpenAI streaming, ensure usage is included in the final chunk.
  if (endpoint === "openai" && stream) {
    const existing =
      (body.stream_options as Record<string, unknown> | undefined) ?? {};
    body.stream_options = { ...existing, include_usage: true };
  }

  const { url, init } = buildUpstreamRequest(
    endpoint,
    baseUrl,
    apiKey,
    body,
    incomingHeaders,
  );

  let upstreamResponse: Response;
  try {
    // 自签网关证书场景下注入自定义 CA dispatcher(见 upstream-dispatcher.ts)。
    upstreamResponse = await fetch(url, withUpstreamDispatcher(init));
  } catch (error) {
    console.error("[proxy] upstream fetch failed", error);
    // Transport failure → refund the entire hold.
    await settleReservation(
      userId,
      reservedCredits,
      zeroUsageEntry(model, endpoint, audit, {
        status: 502,
        latencyMs: Date.now() - startedAt,
        error: `transport: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300),
      }),
      "failed",
      reservedPaid,
    );
    return Response.json(
      { error: { message: "上游请求失败，请稍后重试" } },
      { status: 502 },
    );
  }

  // Non-streaming, OR any error/bodyless response: read once, reconcile, return.
  if (!stream || !upstreamResponse.body || !upstreamResponse.ok) {
    const text = await upstreamResponse.text();
    const latencyMs = Date.now() - startedAt;

    if (upstreamResponse.ok) {
      const usage = emptyUsage();
      let outcome: SettlementOutcome = "unmetered";
      try {
        absorbUsage(usage, JSON.parse(text), endpoint);
        outcome = isMetered(model, usage) ? "metered" : "unmetered";
      } catch {
        // Success but non-JSON body: keep the hold as the charge.
        outcome = "unmetered";
      }
      await finalizeUsage({
        userId,
        model,
        endpoint,
        usage,
        reservedCredits,
        reservedPaid,
        outcome,
        audit,
        usageRate,
        meta: { status: upstreamResponse.status, latencyMs },
      });
    } else {
      // Upstream returned an error status → refund the entire hold, and keep
      // the upstream error message in the audit trail for admin debugging.
      await settleReservation(
        userId,
        reservedCredits,
        zeroUsageEntry(model, endpoint, audit, {
          status: upstreamResponse.status,
          latencyMs,
          error: extractUpstreamError(text),
        }),
        "failed",
        reservedPaid,
      );
    }

    return new Response(text, {
      status: upstreamResponse.status,
      headers: {
        "content-type":
          upstreamResponse.headers.get("content-type") || "application/json",
      },
    });
  }

  // Streaming: forward bytes unchanged while scanning usage. We pump the
  // upstream reader ourselves (instead of TransformStream.flush) so settlement
  // runs on EVERY terminal outcome — normal end, upstream error, AND client
  // disconnect/cancel. Relying on flush() alone leaked the reservation whenever
  // the client aborted the stream (common with Claude Code), because flush is
  // not called on cancel.
  const usage = emptyUsage();
  const decoder = new TextDecoder();
  let scanBuffer = "";
  const upstreamBody = upstreamResponse.body;
  // 首字耗时(TTFT):第一个数据块到达的时间点。
  let firstChunkAt: number | null = null;

  // Settle exactly once. On a cancel/error mid-stream we charge the real usage
  // scanned so far if any; otherwise we refund (a stream aborted before any
  // billable output must not keep the large up-front hold).
  let settled = false;
  async function settleOnce(reason: "end" | "aborted"): Promise<void> {
    if (settled) return;
    settled = true;
    const metered = isMetered(model, usage);
    const outcome: SettlementOutcome =
      reason === "end"
        ? metered
          ? "metered"
          : "unmetered"
        : metered
          ? "metered"
          : "failed";
    await finalizeUsage({
      userId,
      model,
      endpoint,
      usage,
      reservedCredits,
      reservedPaid,
      outcome,
      audit,
      usageRate,
      meta: {
        status: upstreamResponse.status,
        latencyMs: Date.now() - startedAt,
        ttftMs: firstChunkAt !== null ? firstChunkAt - startedAt : undefined,
        error: reason === "aborted" ? "stream_aborted" : undefined,
      },
    }).catch(() => {});
  }

  function scan(chunk: Uint8Array): void {
    scanBuffer += decoder.decode(chunk, { stream: true });
    const lines = scanBuffer.split("\n");
    scanBuffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        absorbUsage(usage, JSON.parse(payload), endpoint);
      } catch {
        // ignore partial/non-JSON data lines
      }
    }
  }

  const forwarded = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstreamBody.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (firstChunkAt === null) firstChunkAt = Date.now();
          controller.enqueue(value);
          scan(value);
        }
        controller.close();
        await settleOnce("end");
      } catch {
        // Upstream error or the consumer went away mid-read.
        try {
          controller.close();
        } catch {
          // already errored/closed
        }
        await settleOnce("aborted");
      } finally {
        reader.releaseLock();
      }
    },
    // Fires when the client disconnects / cancels the response stream.
    async cancel() {
      await settleOnce("aborted");
    },
  });

  return new Response(forwarded, {
    status: upstreamResponse.status,
    headers: {
      "content-type":
        upstreamResponse.headers.get("content-type") || "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
