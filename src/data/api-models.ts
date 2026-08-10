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

/**
 * Real models exposed by the upstream relay `/v1/models` (2026-08 probe).
 * Keep this list 1:1 with upstream ids — no aliases or synthetic variants — so
 * the plaza mirrors exactly what can be called. Admins can re-align anytime via
 * "同步上游模型" (which also prunes ids the upstream no longer lists).
 */
const SEED_INPUTS: SeedInput[] = [
  { id: "claude-sonnet-5", label: "Claude Sonnet 5", contextWindow: 1_000_000 },
  {
    id: "claude-sonnet-4-6",
    label: "Claude Sonnet 4.6",
    contextWindow: 1_000_000,
  },
  { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", contextWindow: 200_000 },
  { id: "claude-opus-4-8", label: "Claude Opus 4.8", contextWindow: 1_000_000 },
  { id: "claude-opus-4-6", label: "Claude Opus 4.6", contextWindow: 1_000_000 },
  { id: "claude-opus-4-5", label: "Claude Opus 4.5", contextWindow: 200_000 },
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", contextWindow: 200_000 },
  {
    id: "google/gemma-4-26B-A4B-it",
    label: "Gemma 4 26B",
    contextWindow: 100_000,
  },
  { id: "zai-org/GLM-5.2", label: "GLM-5.2", contextWindow: 256_000 },
  { id: "Kimi-K3", label: "Kimi K3", contextWindow: 256_000 },
  { id: "qwen3-8b", label: "Qwen3 8B", contextWindow: 32_000 },
];

/**
 * Default per-model prices (USD / 1M tokens). Rough tiers by family; admins can
 * override anything in /admin/api. Opus > Sonnet > Haiku > open models.
 *
 * Prices = real vendor list price (USD / 1M tokens) × PLATFORM_PRICE_MULTIPLIER.
 * Real base tiers:
 *   Opus   $15 / $75   (Claude 3 Opus)
 *   Sonnet $3  / $15    (Claude 3.5 Sonnet)
 *   Haiku  $0.8 / $4    (Claude 3.5 Haiku)
 *   open   $0.2 / $0.6  (hosted open-weight)
 * Cache is priced at ~10% of the input rate.
 */
const PLATFORM_PRICE_MULTIPLIER = 5;

function defaultPriceFor(modelId: string): {
  inputPrice: number;
  outputPrice: number;
  cachePrice: number;
} {
  const id = modelId.toLowerCase();
  const scale = (input: number, output: number, cache: number) => ({
    inputPrice: input * PLATFORM_PRICE_MULTIPLIER,
    outputPrice: output * PLATFORM_PRICE_MULTIPLIER,
    cachePrice: cache * PLATFORM_PRICE_MULTIPLIER,
  });
  if (id.includes("opus")) return scale(15, 75, 1.5);
  if (id.includes("sonnet")) return scale(3, 15, 0.3);
  if (id.includes("haiku")) return scale(0.8, 4, 0.08);
  // open-weight / small models
  return scale(0.2, 0.6, 0.02);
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

export type UpstreamModel = {
  id: string;
  display_name?: string;
  max_tokens?: number;
};

/**
 * Merge an upstream `/v1/models` list into an existing config set:
 * - keep admin edits for models already present
 * - append newly discovered upstream models with default pricing
 * - when `prune` is true, drop local models the upstream no longer lists
 *   (removes stale aliases / retired ids so the catalog matches upstream 1:1),
 *   while preserving upstream ordering.
 */
export function mergeUpstreamModels(
  existing: ModelConfig[],
  upstream: UpstreamModel[],
  options?: { prune?: boolean },
): ModelConfig[] {
  const byId = new Map(existing.map((model) => [model.id, model]));

  function toConfig(remote: UpstreamModel): ModelConfig {
    const brandId = resolveBrandId(remote.id);
    const price = defaultPriceFor(remote.id);
    return {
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
    };
  }

  if (options?.prune) {
    // Rebuild strictly from the upstream list (upstream order), reusing any
    // existing local config — and its admin edits — where the id matches.
    return upstream.map((remote) => byId.get(remote.id) ?? toConfig(remote));
  }

  for (const remote of upstream) {
    if (byId.has(remote.id)) continue;
    byId.set(remote.id, toConfig(remote));
  }
  return [...byId.values()];
}
