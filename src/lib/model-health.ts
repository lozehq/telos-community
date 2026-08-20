import { getRedis } from "@/lib/redis";
import { getModelConfigs, getUpstreamConfig } from "@/lib/api-config-store";
import { withUpstreamDispatcher } from "@/lib/upstream-dispatcher";

/**
 * Real model health via a tiny probe against the upstream OpenAI-compatible
 * endpoint (max_tokens:1). Measures latency + success and classifies status.
 * Results are cached in Redis and read by the public models plaza.
 */

export type ModelStatus = "up" | "degraded" | "down" | "unknown";

export type ModelHealth = {
  status: ModelStatus;
  latencyMs: number | null;
  throughputTps: number | null;
  checkedAt: number | null;
};

const HEALTH_KEY = (modelId: string) => `model:health:${modelId}`;
const HEALTH_TTL_SECONDS = 60 * 60; // stale entries expire after 1h
// Thinking/reasoning models are legitimately slow, so use generous thresholds
// to avoid false "degraded"/"down" flags.
const PROBE_TIMEOUT_MS = 20_000;
const DEGRADED_THRESHOLD_MS = 8_000;

export async function getModelHealth(modelId: string): Promise<ModelHealth> {
  const redis = getRedis();
  const stored = await redis.get<ModelHealth>(HEALTH_KEY(modelId));
  return (
    stored ?? {
      status: "unknown",
      latencyMs: null,
      throughputTps: null,
      checkedAt: null,
    }
  );
}

export async function getModelHealthMap(
  modelIds: string[],
): Promise<Record<string, ModelHealth>> {
  const entries = await Promise.all(
    modelIds.map(async (modelId) => {
      const health = await getModelHealth(modelId);
      return [modelId, health] as const;
    }),
  );
  return Object.fromEntries(entries);
}

async function probeModel(
  baseUrl: string,
  apiKey: string,
  modelId: string,
): Promise<ModelHealth> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const response = await fetch(
      `${baseUrl}/v1/chat/completions`,
      withUpstreamDispatcher({
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
          stream: false,
        }),
        signal: controller.signal,
      }),
    );

    const latencyMs = Date.now() - startedAt;

    if (!response.ok) {
      // Drain body to release the connection.
      await response.text().catch(() => "");
      return {
        status: "down",
        latencyMs,
        throughputTps: null,
        checkedAt: Date.now(),
      };
    }

    let throughputTps: number | null = null;
    try {
      const data = (await response.json()) as {
        usage?: { completion_tokens?: number };
      };
      const outputTokens = data.usage?.completion_tokens ?? 0;
      if (outputTokens > 0 && latencyMs > 0) {
        throughputTps = Math.round((outputTokens / latencyMs) * 1000);
      }
    } catch {
      // non-JSON success is still "up"
    }

    return {
      status: latencyMs <= DEGRADED_THRESHOLD_MS ? "up" : "degraded",
      latencyMs,
      throughputTps,
      checkedAt: Date.now(),
    };
  } catch {
    return {
      status: "down",
      latencyMs: null,
      throughputTps: null,
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Probe a single model on demand (admin "⚡ 测速" per-row action) and persist
 * the result so the public plaza reflects it immediately.
 */
export async function checkSingleModel(modelId: string): Promise<ModelHealth> {
  const { baseUrl, apiKey } = await getUpstreamConfig();
  if (!baseUrl || !apiKey) {
    return {
      status: "unknown",
      latencyMs: null,
      throughputTps: null,
      checkedAt: Date.now(),
    };
  }
  const health = await probeModel(baseUrl, apiKey, modelId);
  const redis = getRedis();
  await redis.set(HEALTH_KEY(modelId), health, { ex: HEALTH_TTL_SECONDS });
  return health;
}

/**
 * Probe every enabled model and persist results. Returns a summary.
 * Runs probes with limited concurrency to avoid hammering the upstream.
 */
export async function checkAllModels(): Promise<{
  checked: number;
  up: number;
  degraded: number;
  down: number;
}> {
  const [{ baseUrl, apiKey }, models] = await Promise.all([
    getUpstreamConfig(),
    getModelConfigs(),
  ]);
  const redis = getRedis();

  const summary = { checked: 0, up: 0, degraded: 0, down: 0 };
  if (!baseUrl || !apiKey) {
    return summary;
  }

  const targets = models.filter((model) => model.enabled);
  const concurrency = 4;

  for (let index = 0; index < targets.length; index += concurrency) {
    const batch = targets.slice(index, index + concurrency);
    const results = await Promise.all(
      batch.map((model) => probeModel(baseUrl, apiKey, model.id)),
    );
    await Promise.all(
      batch.map((model, batchIndex) =>
        redis.set(HEALTH_KEY(model.id), results[batchIndex], {
          ex: HEALTH_TTL_SECONDS,
        }),
      ),
    );
    for (const result of results) {
      summary.checked += 1;
      if (result.status === "up") summary.up += 1;
      else if (result.status === "degraded") summary.degraded += 1;
      else summary.down += 1;
    }
  }

  return summary;
}
