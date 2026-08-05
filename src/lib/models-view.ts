import type { ModelConfig } from "@/data/api-models";
import { getModelConfigs } from "@/lib/api-config-store";
import { getModelHealthMap, type ModelHealth } from "@/lib/model-health";

/**
 * Public-facing model card view = model config (incl. admin pricing) joined
 * with live health (latency / status). Used by the models plaza and the
 * account page's supported-models grid.
 */
export type ModelCardView = ModelConfig & {
  health: ModelHealth;
};

export async function getModelCards(options?: {
  enabledOnly?: boolean;
}): Promise<ModelCardView[]> {
  const all = await getModelConfigs();
  const models = options?.enabledOnly
    ? all.filter((model) => model.enabled)
    : all;
  const healthMap = await getModelHealthMap(models.map((model) => model.id));

  return models.map((model) => ({
    ...model,
    health: healthMap[model.id] ?? {
      status: "unknown",
      latencyMs: null,
      throughputTps: null,
      checkedAt: null,
    },
  }));
}
