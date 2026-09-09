import { getRedis } from "@/lib/redis";
import {
  buildDefaultModelConfigs,
  mergeUpstreamModels,
  repriceModels,
  DEFAULT_PRICE_MULTIPLIER,
  type ModelConfig,
} from "@/data/api-models";

/**
 * Central config for the API relay: upstream endpoint + credentials, the model
 * catalog (with admin-editable pricing), and the default per-user quota.
 * Stored in Redis; env vars act as fallbacks / seeds.
 */

const UPSTREAM_KEY = "config:upstream";
const MODELS_KEY = "config:models";
const DEFAULT_QUOTA_KEY = "config:defaultQuota";
const PRICE_MULTIPLIER_KEY = "config:priceMultiplier";

export type UpstreamConfig = {
  baseUrl: string;
  apiKey: string;
};

function envUpstream(): UpstreamConfig {
  return {
    baseUrl: (process.env.UPSTREAM_BASE_URL ?? "").replace(/\/+$/, ""),
    apiKey: process.env.UPSTREAM_API_KEY ?? "",
  };
}

export async function getUpstreamConfig(): Promise<UpstreamConfig> {
  const redis = getRedis();
  const stored = await redis.get<UpstreamConfig>(UPSTREAM_KEY);
  const fallback = envUpstream();
  if (!stored) return fallback;
  return {
    baseUrl: (stored.baseUrl || fallback.baseUrl).replace(/\/+$/, ""),
    apiKey: stored.apiKey || fallback.apiKey,
  };
}

export async function setUpstreamConfig(
  config: UpstreamConfig,
): Promise<UpstreamConfig> {
  const redis = getRedis();
  const normalized: UpstreamConfig = {
    baseUrl: (config.baseUrl ?? "").replace(/\/+$/, ""),
    apiKey: config.apiKey ?? "",
  };
  await redis.set(UPSTREAM_KEY, normalized);
  return normalized;
}

/**
 * Read the model catalog. Seeds the default catalog on first access so the
 * models plaza is never empty before an admin visits the config page.
 */
export async function getModelConfigs(): Promise<ModelConfig[]> {
  const redis = getRedis();
  const stored = await redis.get<ModelConfig[]>(MODELS_KEY);
  if (Array.isArray(stored) && stored.length > 0) {
    return stored;
  }
  const seeded = buildDefaultModelConfigs();
  await redis.set(MODELS_KEY, seeded);
  return seeded;
}

export async function setModelConfigs(
  models: ModelConfig[],
): Promise<ModelConfig[]> {
  const redis = getRedis();
  await redis.set(MODELS_KEY, models);
  return models;
}

export async function getModelConfig(
  modelId: string,
): Promise<ModelConfig | null> {
  const models = await getModelConfigs();
  // 模型名匹配不区分大小写:glm-5.3 / GLM-5.3 / Kimi-K3 / kimi-k3
  // 都能命中同一条配置,避免因大小写差异触发 404。
  const normalized = modelId.trim().toLowerCase();
  const direct = models.find(
    (model) => model.id.trim().toLowerCase() === normalized,
  );
  if (direct) return direct;
  // 别名解析:客户端输入的非标模型名(如 claude-3-5-sonnet-latest)映射到
  // 后台配置的真实模型,避免 404。
  return (
    models.find((model) =>
      model.aliases?.some((alias) => alias.trim().toLowerCase() === normalized),
    ) ?? null
  );
}

export async function getEnabledModelConfigs(): Promise<ModelConfig[]> {
  const models = await getModelConfigs();
  return models.filter((model) => model.enabled);
}

const FALLBACK_DEFAULT_QUOTA = 5;

export async function getDefaultQuotaCredits(): Promise<number> {
  const redis = getRedis();
  const stored = await redis.get<number>(DEFAULT_QUOTA_KEY);
  if (typeof stored === "number" && Number.isFinite(stored)) {
    return stored;
  }
  const envValue = Number(process.env.DEFAULT_USER_QUOTA_CREDITS);
  return Number.isFinite(envValue) && envValue > 0
    ? envValue
    : FALLBACK_DEFAULT_QUOTA;
}

export async function setDefaultQuotaCredits(credits: number): Promise<number> {
  const redis = getRedis();
  const safe = Number.isFinite(credits) && credits >= 0 ? credits : 0;
  await redis.set(DEFAULT_QUOTA_KEY, safe);
  return safe;
}

export type UpstreamSyncResult = {
  added: string[];
  removed: string[];
  total: number;
  models: ModelConfig[];
};

/**
 * Pull the upstream `/v1/models` list and align the stored catalog to it.
 *
 * Existing entries (and their admin-edited prices / enabled flags) are
 * preserved by id. New upstream ids are appended with default pricing. When
 * `prune` is true (default), local ids the upstream no longer lists — e.g.
 * duplicate aliases or retired models — are removed so the catalog matches
 * upstream 1:1. Returns which ids were added/removed.
 */
export async function syncModelsFromUpstream(options?: {
  prune?: boolean;
  /** false = 只计算 Diff 不落库(同步预览抽屉用)。 */
  save?: boolean;
}): Promise<UpstreamSyncResult> {
  const save = options?.save ?? true;
  const prune = options?.prune ?? true;
  const { baseUrl, apiKey } = await getUpstreamConfig();
  if (!baseUrl) {
    throw new Error("UPSTREAM_NOT_CONFIGURED");
  }

  const response = await fetch(`${baseUrl}/v1/models`, {
    headers: apiKey ? { authorization: `Bearer ${apiKey}` } : undefined,
    // Never cache a model-list probe; we want the live upstream state.
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`UPSTREAM_MODELS_HTTP_${response.status}`);
  }

  const payload = (await response.json()) as {
    data?: Array<{ id: string; display_name?: string; max_tokens?: number }>;
  };
  const upstreamModels = Array.isArray(payload.data) ? payload.data : [];

  const existing = await getModelConfigs();
  const existingIds = new Set(existing.map((model) => model.id));
  const merged = mergeUpstreamModels(existing, upstreamModels, { prune });
  const mergedIds = new Set(merged.map((model) => model.id));

  const added = merged
    .filter((model) => !existingIds.has(model.id))
    .map((model) => model.id);
  const removed = existing
    .filter((model) => !mergedIds.has(model.id))
    .map((model) => model.id);

  if (save && (added.length > 0 || removed.length > 0)) {
    // 新增模型按当前平台倍率定价(而非静态默认值),与全站价格水位保持一致。
    let toSave = merged;
    if (added.length > 0) {
      const multiplier = await getPriceMultiplier();
      const repricedNew = new Map(
        repriceModels(
          merged.filter((model) => added.includes(model.id)),
          multiplier,
        ).map((model) => [model.id, model] as const),
      );
      toSave = merged.map((model) => repricedNew.get(model.id) ?? model);
    }
    await setModelConfigs(toSave);
  }

  return { added, removed, total: merged.length, models: merged };
}

/**
 * The platform price multiplier: effective per-model prices = base vendor rate
 * × this value. Stored in Redis so admins can tune credit burn rate live;
 * falls back to {@link DEFAULT_PRICE_MULTIPLIER}.
 */
export async function getPriceMultiplier(): Promise<number> {
  const redis = getRedis();
  const stored = await redis.get<number>(PRICE_MULTIPLIER_KEY);
  if (typeof stored === "number" && Number.isFinite(stored) && stored > 0) {
    return stored;
  }
  return DEFAULT_PRICE_MULTIPLIER;
}

export type ApplyMultiplierResult = {
  multiplier: number;
  models: ModelConfig[];
};

/**
 * Set the platform price multiplier and re-price the whole catalog to
 * `basePrice × multiplier` in one atomic admin action. Because prices are
 * always derived from the stable base anchor (never the current price),
 * applying a multiplier is idempotent and never compounds.
 */
export async function setPriceMultiplier(
  multiplier: number,
): Promise<ApplyMultiplierResult> {
  const safe =
    Number.isFinite(multiplier) && multiplier > 0 ? multiplier : DEFAULT_PRICE_MULTIPLIER;
  const redis = getRedis();
  const models = await getModelConfigs();
  const repriced = repriceModels(models, safe);
  await redis.set(PRICE_MULTIPLIER_KEY, safe);
  await setModelConfigs(repriced);
  return { multiplier: safe, models: repriced };
}
