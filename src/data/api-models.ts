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
  /**
   * 缓存省钱开关(默认 true)。false 时:命中缓存的 token 不再按缓存价折扣,
   * 而是按输入价全额计费;Anthropic 请求的 cache_control 标记会在转发前被
   * 剥离(避免平台反贴 cache 写入费);前台不再展示缓存价与「缓存节省」。
   */
  cacheEnabled?: boolean;
  description?: string;
  /**
   * 模型别名:客户端用这些名字调用时解析到本模型(解决非标模型名 404)。
   * 例如 aliases: ["claude-3-5-sonnet-latest"] → 解析到 claude-sonnet-5。
   */
  aliases?: string[];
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
  /**
   * 客户端别名:用这些名字(裸名 / 小写等)调用时解析到本模型,避免非标模型名
   * 触发 404。别名匹配不区分大小写(见 api-config-store.getModelConfig)。
   */
  aliases?: string[];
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
  {
    id: "zai-org/GLM-5.3",
    label: "GLM-5.3",
    contextWindow: 256_000,
    aliases: ["GLM-5.3", "glm-5.3"],
  },
  {
    id: "zai-org/GLM-5.3-Flash",
    label: "GLM-5.3-Flash",
    contextWindow: 256_000,
    aliases: ["GLM-5.3-Flash", "glm-5.3-flash"],
  },
  { id: "zai-org/GLM-5.2", label: "GLM-5.2", contextWindow: 256_000 },
  {
    id: "Kimi-K3",
    label: "Kimi K3",
    contextWindow: 256_000,
    aliases: ["kimi-k3", "Kimi K3"],
  },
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
 * Real vendor list price anchor (USD / 1M tokens) by model family, verified
 * against vendor pricing pages on 2026-08-13:
 *   Opus 4.5+  $5 / $25     (Anthropic repriced Opus; cache read $0.50)
 *   Sonnet 5   $2 / $10     (cache read $0.20)
 *   Sonnet 4.x $3 / $15     (cache read $0.30)
 *   Haiku 4.5  $1 / $5      (cache read $0.10)
 *   Kimi K3    $3 / $15     (Moonshot list price; cache hit $0.30)
 *   GLM-5.2    $1.4 / $4.4  (Z.ai list price)
 *   open       $0.2 / $0.6  (hosted open-weight)
 * The platform multiplier is applied ON TOP of this; this is never multiplied
 * itself, so it stays a stable base regardless of how many times the
 * multiplier changes. Cache price is the cache-READ rate (~10% of input).
 */
export function basePriceFor(modelId: string): PriceTriple {
  const id = modelId.toLowerCase();
  if (id.includes("opus"))
    return { inputPrice: 5, outputPrice: 25, cachePrice: 0.5 };
  // Sonnet 5 is cheaper than the 4.x generation — check it first.
  if (id.includes("sonnet-5") || id.includes("sonnet5"))
    return { inputPrice: 2, outputPrice: 10, cachePrice: 0.2 };
  if (id.includes("sonnet"))
    return { inputPrice: 3, outputPrice: 15, cachePrice: 0.3 };
  if (id.includes("haiku"))
    return { inputPrice: 1, outputPrice: 5, cachePrice: 0.1 };
  // Kimi K3 list price (Moonshot, 2026-07): $3 / $15, cache hits $0.30.
  if (id.includes("kimi"))
    return { inputPrice: 3, outputPrice: 15, cachePrice: 0.3 };
  // GLM-5.2 (Z.ai) list price: $1.40 in / $4.40 out per 1M tokens.
  // GLM-5.3-Flash(Z.ai)市价:$0.15 / $0.50 每 1M tokens(缓存 $0.03)。
  // 必须先于 glm 判断 —— "glm-5.3-flash" 同时含两个关键词。
  if (id.includes("flash"))
    return { inputPrice: 0.15, outputPrice: 0.5, cachePrice: 0.03 };
  // GLM-5.3(Z.ai)市价:$1.40 / $4.40 每 1M tokens(缓存 $0.26,2026-09)。
  if (id.includes("glm"))
    return { inputPrice: 1.4, outputPrice: 4.4, cachePrice: 0.26 };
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
  aliases?: string[];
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
    ...(input.aliases ? { aliases: input.aliases } : {}),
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

/* ------------------------------------------------------------------------ */
/* 预置价格档位(定价解耦)                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Preset price tiers. Each tier re-derives a model's EFFECTIVE price from its
 * stable base anchor × the tier's factor. Because tiers always compute from the
 * base (never from the current price), applying a tier is idempotent and never
 * compounds — same guarantee as the global multiplier, but scoped to a chosen
 * subset of models.
 *
 * Decoupled semantics: a model's stored inputPrice/outputPrice/cachePrice IS
 * the final billed price. Tiers and the global multiplier are just batch tools
 * to set those fields; editing a model's price directly always wins.
 */
export type PricePresetId = "free" | "standard" | "premium";

export type PricePreset = {
  id: PricePresetId;
  label: string;
  description: string;
  /** Multiplier applied to the model's base price. */
  factor: number;
};

export const PRICE_PRESETS: readonly PricePreset[] = [
  {
    id: "free",
    label: "公益档",
    description: "基准价 × 0.5,面向分享/公益用途的低价",
    factor: 0.5,
  },
  {
    id: "standard",
    label: "标准档",
    description: "基准价 × 1,即真实厂商价",
    factor: 1,
  },
  {
    id: "premium",
    label: "旗舰档",
    description: "基准价 × 2,面向高优先级/高成本场景",
    factor: 2,
  },
] as const;

export function getPricePreset(id: string): PricePreset | null {
  return PRICE_PRESETS.find((preset) => preset.id === id) ?? null;
}

/**
 * Apply a price preset to the given subset of models (by id). Only the listed
 * models are re-priced; others are returned unchanged. Token-billed models are
 * re-derived from base × factor; request-billed models scale their flat price
 * by the same factor. Pure function — returns a new array.
 */
export function applyPricePreset(
  models: ModelConfig[],
  presetId: PricePresetId,
  modelIds: string[],
): ModelConfig[] {
  const preset = getPricePreset(presetId);
  if (!preset) return models;
  const targets = new Set(modelIds);

  return models.map((model) => {
    if (!targets.has(model.id)) return model;
    if (model.billing === "request") {
      const baseRequest = model.requestPrice ?? 0;
      return { ...model, requestPrice: roundPrice(baseRequest * preset.factor) };
    }
    const base = resolveBasePrice(model);
    const effective = applyMultiplier(base, preset.factor);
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
