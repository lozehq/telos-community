import type { AiBrandId } from "@/data/ai-map-logos";

export type ModelBilling = "token" | "request";

/**
 * One entry per model the relay exposes. Prices are admin-editable and stored in
 * Redis (`config:models`); this file is only the initial seed / default catalog.
 *
 * Price units:
 * - inputPrice / outputPrice / cachePrice: USD per 1,000,000 tokens
 * - requestPrice: USD per request (used when billing === "request")
 */
export type ModelConfig = {
  id: string;
  label: string;
  brandId: AiBrandId;
  provider: string;
  contextWindow: number;
  enabled: boolean;
  billing: ModelBilling;
  inputPrice?: number;
  outputPrice?: number;
  cachePrice?: number;
  requestPrice?: number;
  description?: string;
};

/**
 * Map an upstream model id to one of the known brand logos.
 * Falls back to "openai" so unknown ids still render a chip.
 */
export function resolveBrandId(modelId: string): AiBrandId {
  const id = modelId.toLowerCase();
  if (id.includes("claude")) return "anthropic";
  if (id.includes("gpt") || id.includes("o1") || id.includes("codex"))
    return "openai";
  if (id.includes("glm") || id.includes("zai") || id.includes("zhipu"))
    return "zhipu";
  if (id.includes("qwen") || id.includes("tongyi")) return "alibaba";
  if (id.includes("gemma") || id.includes("gemini") || id.includes("google"))
    return "google";
  if (id.includes("deepseek")) return "deepseek";
  if (id.includes("llama") || id.includes("meta")) return "meta";
  if (id.includes("mistral")) return "mistral";
  if (id.includes("grok")) return "xai";
  if (id.includes("kimi") || id.includes("moonshot")) return "moonshot";
  return "openai";
}

/**
 * Provider label shown on the card (from upstream `owned_by`, best-effort by brand).
 */
function providerFor(brandId: AiBrandId): string {
  const labels: Partial<Record<AiBrandId, string>> = {
    anthropic: "anthropic",
    openai: "openai",
    zhipu: "zhipu",
    alibaba: "alibaba",
    google: "google",
  };
  return labels[brandId] ?? brandId;
}

type SeedInput = {
  id: string;
  label: string;
  contextWindow: number;
};

/** Real models discovered on the upstream relay (2026-08 probe). */
const SEED_INPUTS: SeedInput[] = [
  { id: "claude-sonnet-5", label: "Claude Sonnet 5", contextWindow: 1_000_000 },
  {
    id: "claude-sonnet-5-thinking",
    label: "Claude Sonnet 5 (Thinking)",
    contextWindow: 1_000_000,
  },
  {
    id: "claude-sonnet-4-6",
    label: "Claude Sonnet 4.6",
    contextWindow: 1_000_000,
  },
  {
    id: "claude-sonnet-4-6-thinking",
    label: "Claude Sonnet 4.6 (Thinking)",
    contextWindow: 1_000_000,
  },
  { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", contextWindow: 200_000 },
  {
    id: "claude-sonnet-4-5-thinking",
    label: "Claude Sonnet 4.5 (Thinking)",
    contextWindow: 200_000,
  },
  { id: "claude-opus-4-8", label: "Claude Opus 4.8", contextWindow: 1_000_000 },
  {
    id: "claude-opus-4-8-thinking",
    label: "Claude Opus 4.8 (Thinking)",
    contextWindow: 1_000_000,
  },
  { id: "claude-opus-4-6", label: "Claude Opus 4.6", contextWindow: 1_000_000 },
  {
    id: "claude-opus-4-6-thinking",
    label: "Claude Opus 4.6 (Thinking)",
    contextWindow: 1_000_000,
  },
  { id: "claude-opus-4-5", label: "Claude Opus 4.5", contextWindow: 200_000 },
  {
    id: "claude-opus-4-5-thinking",
    label: "Claude Opus 4.5 (Thinking)",
    contextWindow: 200_000,
  },
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", contextWindow: 200_000 },
  {
    id: "claude-haiku-4-5-thinking",
    label: "Claude Haiku 4.5 (Thinking)",
    contextWindow: 200_000,
  },
  { id: "claude-4.6-sonnet", label: "Claude 4.6 Sonnet", contextWindow: 1_000_000 },
  { id: "claude-4.6-opus", label: "Claude 4.6 Opus", contextWindow: 1_000_000 },
  { id: "claude-4.5-haiku", label: "Claude 4.5 Haiku", contextWindow: 200_000 },
  {
    id: "google/gemma-4-26B-A4B-it",
    label: "Gemma 4 26B",
    contextWindow: 100_000,
  },
  { id: "zai-org/GLM-5.2", label: "GLM-5.2", contextWindow: 256_000 },
  { id: "qwen3-8b", label: "Qwen3 8B", contextWindow: 32_000 },
];

/**
 * Default per-model prices (USD / 1M tokens). Rough tiers by family; admins can
 * override anything in /admin/api. Opus > Sonnet > Haiku > open models.
 */
function defaultPriceFor(modelId: string): {
  inputPrice: number;
  outputPrice: number;
  cachePrice: number;
} {
  const id = modelId.toLowerCase();
  if (id.includes("opus"))
    return { inputPrice: 5, outputPrice: 25, cachePrice: 0.5 };
  if (id.includes("sonnet"))
    return { inputPrice: 3, outputPrice: 15, cachePrice: 0.3 };
  if (id.includes("haiku"))
    return { inputPrice: 0.8, outputPrice: 4, cachePrice: 0.08 };
  // open-weight / small models
  return { inputPrice: 0.2, outputPrice: 0.6, cachePrice: 0.02 };
}

export function buildDefaultModelConfigs(): ModelConfig[] {
  return SEED_INPUTS.map((seed) => {
    const brandId = resolveBrandId(seed.id);
    const price = defaultPriceFor(seed.id);
    return {
      id: seed.id,
      label: seed.label,
      brandId,
      provider: providerFor(brandId),
      contextWindow: seed.contextWindow,
      enabled: true,
      billing: "token",
      inputPrice: price.inputPrice,
      outputPrice: price.outputPrice,
      cachePrice: price.cachePrice,
      description: "",
    } satisfies ModelConfig;
  });
}

/**
 * Merge an upstream `/v1/models` list into an existing config set:
 * - keep admin edits for models already present
 * - append newly discovered upstream models with default pricing
 */
export function mergeUpstreamModels(
  existing: ModelConfig[],
  upstream: Array<{ id: string; display_name?: string; max_tokens?: number }>,
): ModelConfig[] {
  const byId = new Map(existing.map((model) => [model.id, model]));
  for (const remote of upstream) {
    if (byId.has(remote.id)) continue;
    const brandId = resolveBrandId(remote.id);
    const price = defaultPriceFor(remote.id);
    byId.set(remote.id, {
      id: remote.id,
      label: remote.display_name || remote.id,
      brandId,
      provider: providerFor(brandId),
      contextWindow: remote.max_tokens ?? 0,
      enabled: true,
      billing: "token",
      inputPrice: price.inputPrice,
      outputPrice: price.outputPrice,
      cachePrice: price.cachePrice,
      description: "",
    });
  }
  return [...byId.values()];
}
