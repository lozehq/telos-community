import type { AiBrandId } from "@/data/ai-map-logos";

export type ModelBilling = "token" | "request";

/**
 * One entry per model the relay exposes. Prices are admin-editable and stored in
 * Redis (`config:models`); this file is only the initial seed / default catalog.
 *
 * Price units:
 * - inputPrice / outputPrice / cachePrice: USD per 1,000,000 tokens (the
 *   EFFECTIVE prices actually charged = base price × platform multiplier)
 * - baseInputPrice / baseOutputPrice / baseCachePrice: the real vendor list
 *   price anchor (USD / 1M tokens). The platform multiplier is always applied
 *   to these, so changing the multiplier never compounds — effective price is
 *   recomputed from the base each time.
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
  baseInputPrice?: number;
  baseOutputPrice?: number;
  baseCachePrice?: number;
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
 * Default platform price multiplier applied on top of the real vendor base
 * price. Admin-overridable at runtime via `config:priceMultiplier`.
 */
export const DEFAULT_PRICE_MULTIPLIER = 5;

export type PriceTriple = {
  inputPrice: number;
  outputPrice: number;
  cachePrice: number;
};

/**
 * Real vendor list price anchor (USD / 1M tokens) by model family. The platform
 * multiplier is applied ON TOP of this; this is never multiplied itself, so it
 * stays a stable base regardless of how many times the multiplier changes.
 *   Opus    $15 / $75    (Claude 3 Opus)
 *   Sonnet  $3  / $15    (Claude 3.5 Sonnet)
 *   Haiku   $0.8 / $4    (Claude 3.5 Haiku)
 *   Kimi K3 $15 / $75    (flagship — priced at the Opus tier per product decision)
 *   GLM-5.2 $1.4 / $4.4  (Z.ai list price, 2026-08)
 *   open    $0.2 / $0.6  (hosted open-weight)
 * Cache is priced at ~10% of the input rate.
 */
export function basePriceFor(modelId: string): PriceTriple {
  const id = modelId.toLowerCase();
  if (id.includes("opus"))
    return { inputPrice: 15, outputPrice: 75, cachePrice: 1.5 };
  if (id.includes("sonnet"))
    return { inputPrice: 3, outputPrice: 15, cachePrice: 0.3 };
  if (id.includes("haiku"))
    return { inputPrice: 0.8, outputPrice: 4, cachePrice: 0.08 };
  // Kimi K3 is billed at the Opus tier (product decision, not a vendor rate).
  if (id.includes("kimi"))
    return { inputPrice: 15, outputPrice: 75, cachePrice: 1.5 };
  // GLM-5.2 (Z.ai) list price: $1.40 in / $4.40 out per 1M tokens.
  if (id.includes("glm"))
    return { inputPrice: 1.4, outputPrice: 4.4, cachePrice: 0.14 };
  // open-weight / small models
  return { inputPrice: 0.2, outputPrice: 0.6, cachePrice: 0.02 };
}

/** Round to at most 4 decimals to avoid float noise in stored/displayed prices. */
function roundPrice(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Apply a multiplier to a base price triple, producing effective prices. */
export function applyMultiplier(
  base: PriceTriple,
  multiplier: number,
): PriceTriple {
  const safe = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  return {
    inputPrice: roundPrice(base.inputPrice * safe),
    outputPrice: roundPrice(base.outputPrice * safe),
    cachePrice: roundPrice(base.cachePrice * safe),
  };
}

/** A fresh model config carrying BOTH the base anchor and the effective price. */
function buildModelConfig(input: {
  id: string;
  label: string;
  contextWindow: number;
}): ModelConfig {
  const brandId = resolveBrandId(input.id);
  const base = basePriceFor(input.id);
  const effective = applyMultiplier(base, DEFAULT_PRICE_MULTIPLIER);
  return {
    id: input.id,
    label: input.label,
    brandId,
    provider: providerFor(brandId),
    contextWindow: input.contextWindow,
    enabled: true,
    billing: "token",
    inputPrice: effective.inputPrice,
    outputPrice: effective.outputPrice,
    cachePrice: effective.cachePrice,
    baseInputPrice: base.inputPrice,
    baseOutputPrice: base.outputPrice,
    baseCachePrice: base.cachePrice,
    description: "",
  } satisfies ModelConfig;
}

export function buildDefaultModelConfigs(): ModelConfig[] {
  return SEED_INPUTS.map((seed) => buildModelConfig(seed));
}

/**
 * The base price anchor for a model: prefer stored base prices, else infer from
 * the family tier. Lets us re-derive effective prices for older entries that
 * were stored before base prices existed.
 */
export function resolveBasePrice(model: ModelConfig): PriceTriple {
  const inferred = basePriceFor(model.id);
  return {
    inputPrice: model.baseInputPrice ?? inferred.inputPrice,
    outputPrice: model.baseOutputPrice ?? inferred.outputPrice,
    cachePrice: model.baseCachePrice ?? inferred.cachePrice,
  };
}

/**
 * Re-price every token-billed model to `basePrice × multiplier`, backfilling
 * base prices from the family tier for older entries that lack them. Per-request
 * models are left untouched. Pure function — returns a new array.
 */
export function repriceModels(
  models: ModelConfig[],
  multiplier: number,
): ModelConfig[] {
  return models.map((model) => {
    if (model.billing === "request") return model;
    const base = resolveBasePrice(model);
    const effective = applyMultiplier(base, multiplier);
    return {
      ...model,
      baseInputPrice: base.inputPrice,
      baseOutputPrice: base.outputPrice,
      baseCachePrice: base.cachePrice,
      inputPrice: effective.inputPrice,
      outputPrice: effective.outputPrice,
      cachePrice: effective.cachePrice,
    };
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
    // Carry both the base anchor and effective price for new upstream models.
    return {
      ...buildModelConfig({
        id: remote.id,
        label: remote.display_name || remote.id,
        contextWindow: remote.max_tokens ?? 0,
      }),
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
