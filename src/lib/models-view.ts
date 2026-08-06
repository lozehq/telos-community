import type { ModelConfig } from "@/data/api-models";
import { getModelConfigs } from "@/lib/api-config-store";
import { getModelHealthMap, type ModelHealth } from "@/lib/model-health";
import { getModelCallStatsMap, type ModelCallStats } from "@/lib/quota-store";

/**
 * Public-facing model card view = model config (incl. admin pricing) joined
 * with live health (latency / status) and recent request counts. Used by the
 * models plaza and the account page's supported-models grid.
 */
export type ModelCardView = ModelConfig & {
  health: ModelHealth;
  callStats: ModelCallStats;
};

const EMPTY_CALL_STATS: ModelCallStats = {
  lastHour: 0,
  last24h: 0,
  last7d: 0,
};

export async function getModelCards(options?: {
  enabledOnly?: boolean;
}): Promise<ModelCardView[]> {
  const all = await getModelConfigs();
  const models = options?.enabledOnly
    ? all.filter((model) => model.enabled)
    : all;
  const modelIds = models.map((model) => model.id);
  const [healthMap, callStatsMap] = await Promise.all([
    getModelHealthMap(modelIds),
    getModelCallStatsMap(modelIds),
  ]);

  return models.map((model) => ({
    ...model,
    health: healthMap[model.id] ?? {
      status: "unknown",
      latencyMs: null,
      throughputTps: null,
      checkedAt: null,
    },
    callStats: callStatsMap[model.id] ?? EMPTY_CALL_STATS,
  }));
}
