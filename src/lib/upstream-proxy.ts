import type { ModelConfig } from "@/data/api-models";
import { getUpstreamConfig } from "@/lib/api-config-store";
import { computeCost, type TokenUsage } from "@/lib/pricing";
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
): UsageLogEntry {
  return {
    ts: Date.now(),
    model: model.id,
    endpoint,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cost: 0,
    keyId: audit.keyId,
    keyPrefix: audit.keyPrefix,
    ip: audit.ip,
  };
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
    }
  } else {
    const usage = record.usage as Record<string, number> | undefined;
    if (usage) {
      acc.inputTokens = usage.prompt_tokens ?? acc.inputTokens;
      acc.outputTokens = usage.completion_tokens ?? acc.outputTokens;
    }
  }
}

/** True once we have real token counts (or the model is billed per-request). */
function isMetered(model: ModelConfig, usage: UsageAccumulator): boolean {
  if (model.billing === "request") return true;
  return usage.inputTokens > 0 || usage.outputTokens > 0;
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
  outcome: SettlementOutcome;
  audit: AuditContext;
}): Promise<void> {
  const { userId, model, endpoint, usage, reservedCredits, outcome, audit } =
    options;
  const tokenUsage: TokenUsage = {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cachedTokens: usage.cachedTokens,
  };
  const cost = computeCost(model, tokenUsage);
  const totalTokens = usage.inputTokens + usage.outputTokens;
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
      cost,
      keyId: audit.keyId,
      keyPrefix: audit.keyPrefix,
      ip: audit.ip,
    },
    outcome,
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
  model: ModelConfig;
  body: Record<string, unknown>;
  stream: boolean;
  incomingHeaders: Headers;
  reservedCredits: number;
}): Promise<Response> {
  const { endpoint, userId, model, stream, incomingHeaders, reservedCredits } =
    options;
  const audit: AuditContext = {
    keyId: options.keyId,
    keyPrefix: options.keyPrefix,
    ip: options.ip,
  };
  const { baseUrl, apiKey } = await getUpstreamConfig();

  if (!baseUrl || !apiKey) {
    // Never sent upstream → refund the entire hold.
    await settleReservation(
      userId,
      reservedCredits,
      zeroUsageEntry(model, endpoint, audit),
      "failed",
    );
    return Response.json(
      { error: { message: "上游 API 未配置，请联系管理员" } },
      { status: 503 },
    );
  }

  // For OpenAI streaming, ensure usage is included in the final chunk.
  const body: Record<string, unknown> = { ...options.body };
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
    upstreamResponse = await fetch(url, init);
  } catch (error) {
    console.error("[proxy] upstream fetch failed", error);
    // Transport failure → refund the entire hold.
    await settleReservation(
      userId,
      reservedCredits,
      zeroUsageEntry(model, endpoint, audit),
      "failed",
    );
    return Response.json(
      { error: { message: "上游请求失败，请稍后重试" } },
      { status: 502 },
    );
  }

  // Non-streaming, OR any error/bodyless response: read once, reconcile, return.
  if (!stream || !upstreamResponse.body || !upstreamResponse.ok) {
    const text = await upstreamResponse.text();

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
        outcome,
        audit,
      });
    } else {
      // Upstream returned an error status → refund the entire hold.
      await settleReservation(
        userId,
        reservedCredits,
        zeroUsageEntry(model, endpoint, audit),
        "failed",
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

  // Streaming: tee-scan usage while forwarding bytes unchanged.
  const usage = emptyUsage();
  const decoder = new TextDecoder();
  let scanBuffer = "";

  const meteringStream = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk); // forward untouched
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
    },
    async flush() {
      // If we scanned real usage, charge it; otherwise keep the hold (a dropped
      // stream must not be free). Reconciliation errors are swallowed so they
      // never surface to the client mid-stream.
      const outcome: SettlementOutcome = isMetered(model, usage)
        ? "metered"
        : "unmetered";
      await finalizeUsage({
        userId,
        model,
        endpoint,
        usage,
        reservedCredits,
        outcome,
        audit,
      }).catch(() => {});
    },
  });

  const forwarded = upstreamResponse.body.pipeThrough(meteringStream);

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
