import type { ModelConfig } from "@/data/api-models";
import { getUpstreamConfig } from "@/lib/api-config-store";
import { computeCost, type TokenUsage } from "@/lib/pricing";
import { recordUsage } from "@/lib/quota-store";

/**
 * Transparent pass-through proxy to the upstream relay + token metering.
 *
 * The upstream is both Anthropic (/v1/messages) and OpenAI
 * (/v1/chat/completions) compatible, so we forward the body unchanged and only
 * swap the auth header + inject OpenAI `stream_options.include_usage` so usage
 * is reported on streamed responses.
 */

export type ProxyEndpoint = "anthropic" | "openai";

type UsageAccumulator = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
};

function emptyUsage(): UsageAccumulator {
  return { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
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
}): Promise<void> {
  const { userId, model, endpoint, usage } = options;
  const tokenUsage: TokenUsage = {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cachedTokens: usage.cachedTokens,
  };
  const cost = computeCost(model, tokenUsage);
  const totalTokens = usage.inputTokens + usage.outputTokens;
  await recordUsage(userId, {
    ts: Date.now(),
    model: model.id,
    endpoint,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens,
    cost,
  });
}

/**
 * Forward the request to the upstream and meter token usage.
 * Supports both streaming (SSE) and non-streaming responses.
 */
export async function proxyAndMeter(options: {
  endpoint: ProxyEndpoint;
  userId: string;
  model: ModelConfig;
  body: Record<string, unknown>;
  stream: boolean;
  incomingHeaders: Headers;
}): Promise<Response> {
  const { endpoint, userId, model, stream, incomingHeaders } = options;
  const { baseUrl, apiKey } = await getUpstreamConfig();

  if (!baseUrl || !apiKey) {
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
    return Response.json(
      { error: { message: "上游请求失败，请稍后重试" } },
      { status: 502 },
    );
  }

  // Non-streaming: read once, meter, return.
  if (!stream || !upstreamResponse.body) {
    const text = await upstreamResponse.text();
    if (upstreamResponse.ok) {
      try {
        const parsed = JSON.parse(text);
        const usage = emptyUsage();
        absorbUsage(usage, parsed, endpoint);
        await finalizeUsage({ userId, model, endpoint, usage });
      } catch {
        // If body isn't JSON we still return it verbatim (no metering).
      }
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
      await finalizeUsage({ userId, model, endpoint, usage }).catch(() => {});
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
