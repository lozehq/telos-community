import { getRedis } from "@/lib/redis";
import {
  buildDefaultModelConfigs,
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
  return models.find((model) => model.id === modelId) ?? null;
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
