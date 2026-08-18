import type { ModelConfig, PriceTriple } from "@/data/api-models";
import { basePriceFor } from "@/data/api-models";
import { getModelConfigs, getPriceMultiplier } from "@/lib/api-config-store";
import { getModelHealthMap, type ModelHealth } from "@/lib/model-health";
import { getModelCallStatsMap, type ModelCallStats } from "@/lib/quota-store";
import { getAccountRate } from "@/lib/usage-rate-store";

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

/* ------------------------------------------------------------------------ */
/* 价格构成(倍率叠加透明化)                                                  */
/* ------------------------------------------------------------------------ */

/** 单模型的完整价格构成:厂商基准 × 平台倍率 = 平台单价 × 账号倍率 = 实价。 */
export type ModelPricingBreakdown = {
  /** 厂商基准价(request 计费模型为 null,无 token 基准)。 */
  base: PriceTriple | null;
  /** 平台倍率(config 价 = 基准 × 此值)。 */
  platformMultiplier: number;
  /** 平台单价(即管理后台配置的展示价)。 */
  platform: {
    inputPrice?: number;
    outputPrice?: number;
    cachePrice?: number;
    requestPrice?: number;
  };
  /** 当前登录用户的账号倍率;未登录为 null。 */
  accountRate: number | null;
  /** 平台单价 × 账号倍率;未登录为 null。 */
  yours: {
    inputPrice?: number;
    outputPrice?: number;
    cachePrice?: number;
    requestPrice?: number;
  } | null;
};

function scalePrice(
  value: number | undefined,
  rate: number,
): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  // 4 位小数,与 applyMultiplier 的精度约定一致。
  return Math.round(value * rate * 10000) / 10000;
}

/**
 * Attach the full price-composition stack to each model card. Logged-in users
 * also get `yours` (platform price × their account rate); guests see the stack
 * down to the platform price only. The account-rate VALUE itself is internal
 * operations data — it is only exposed to admins (`isAdmin`); regular users
 * just see their final prices with no multiplier mechanics revealed.
 */
export async function withPricingBreakdown(
  models: ModelCardView[],
  userId: string | null,
  isAdmin = false,
): Promise<Array<ModelCardView & { pricing: ModelPricingBreakdown }>> {
  const [platformMultiplier, rawRate] = await Promise.all([
    getPriceMultiplier(),
    userId ? getAccountRate(userId) : Promise.resolve(null),
  ]);
  const effectiveRate = rawRate ?? 1;
  // 倍率数值仅管理员可见;普通用户拿到实价(yours)但看不到倍率本身。
  const accountRate = isAdmin ? rawRate : null;

  return models.map((model) => {
    // 缓存省钱关闭的模型:价格构成里不输出缓存价 —— 缓存 token 按输入价
    // 计费(无折扣可展示),前台缓存价与「缓存节省」徽章随之隐藏。
    const cacheOff = model.cacheEnabled === false;
    const platform = {
      inputPrice: model.inputPrice,
      outputPrice: model.outputPrice,
      cachePrice: cacheOff ? undefined : model.cachePrice,
      requestPrice: model.requestPrice,
    };
    const yours =
      userId !== null
        ? {
            inputPrice: scalePrice(model.inputPrice, effectiveRate),
            outputPrice: scalePrice(model.outputPrice, effectiveRate),
            cachePrice: cacheOff
              ? undefined
              : scalePrice(model.cachePrice, effectiveRate),
            requestPrice: scalePrice(model.requestPrice, effectiveRate),
          }
        : null;
    return {
      ...model,
      pricing: {
        base: model.billing === "token" ? basePriceFor(model.id) : null,
        platformMultiplier,
        platform,
        accountRate,
        yours,
      },
    };
  });
}
