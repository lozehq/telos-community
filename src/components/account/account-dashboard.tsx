"use client";

import { useCallback, useEffect, useState } from "react";
import { QuotaOverview } from "@/components/account/quota-overview";
import { MyPricing } from "@/components/account/my-pricing";
import { ApiKeysPanel } from "@/components/account/api-keys-panel";
import { AccountUsage } from "@/components/account/account-usage";
import { RedeemPanel } from "@/components/account/redeem-panel";

export type ApiKeyRecord = {
  keyId: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
  modelAccess?: { mode: "allow" | "deny"; models: string[] };
};

export type QuotaSnapshot = {
  limitCredits: number;
  usedCredits: number;
  remainingCredits: number;
};

export type PlanWindowUsage = {
  used: number;
  limit: number | null;
  windowStart: number;
  windowEnd: number;
};

export type AccountPlanInfo = {
  planId: string;
  plan: { label: string; description?: string };
  windows: { h5: PlanWindowUsage; week: PlanWindowUsage; month: PlanWindowUsage };
  /** 会员有效期剩余天数:null/undefined = 永久;0 = 已过期 */
  daysRemaining?: number | null;
  expired?: boolean;
};

export type ModelPricingEntry = {
  label: string;
  platform: {
    inputPrice?: number;
    outputPrice?: number;
    cachePrice?: number;
    requestPrice?: number;
  };
  yours: {
    inputPrice?: number;
    outputPrice?: number;
    cachePrice?: number;
    requestPrice?: number;
  };
};

export type CreditGrantInfo = {
  id: string;
  amount: number;
  /** ms epoch;null = 永久包。 */
  expiresAt: number | null;
  consumed: number;
  remaining: number;
};

export type PaidQuotaInfo = {
  paidLimitCredits: number;
  paidUsedCredits: number;
  paidRemainingCredits: number;
  grants?: CreditGrantInfo[];
};

export type UsageData = {
  quota: QuotaSnapshot;
  /** 付费额度桶（充值余额）。 */
  paid?: PaidQuotaInfo;
  /** 未到期活动额度包(兑换码发放)。 */
  grants?: CreditGrantInfo[];
  /** 无限额度体验截止(ms epoch);null/undefined = 无生效中的体验。 */
  unlimitedUntil?: number | null;
  /** 当前用户是否管理员(倍率数值仅管理员可见)。 */
  isAdmin?: boolean;
  daily: { label: string; tokens: number; cost: number; calls: number }[];
  costByModel: { model: string; cost: number; tokens: number }[];
  perKey: { keyPrefix: string; calls: number; tokens: number; cost: number }[];
  accountPlan?: AccountPlanInfo;
  /** 当前账号的消耗倍率(平台价 × 此值 = 实扣)。 */
  accountRate?: number;
  /** 我用过的模型的价格对照(平台价 vs 我的实价)。 */
  modelPricing?: Record<string, ModelPricingEntry>;
  recent: {
    ts: number;
    model: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    cachedTokens: number;
    cost: number;
    keyPrefix: string;
  }[];
};

/**
 * Personal-center data hub. Fetches /api/keys and /api/account/usage ONCE and
 * fans the result out to the quota overview, keys panel, and usage analytics —
 * previously each panel fetched the same usage endpoint independently, so the
 * page rendered the same quota/plan cards twice.
 */
export function AccountDashboard() {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [models, setModels] = useState<{ id: string; label: string }[]>([]);
  const [usage, setUsage] = useState<UsageData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [keysResponse, usageResponse] = await Promise.all([
        fetch("/api/keys", { cache: "no-store" }),
        fetch("/api/account/usage", { cache: "no-store" }),
      ]);
      if (keysResponse.ok) {
        const data = (await keysResponse.json()) as {
          keys?: ApiKeyRecord[];
          models?: { id: string; label: string }[];
        };
        setKeys(data.keys ?? []);
        setModels(data.models ?? []);
      }
      if (usageResponse.ok) {
        setUsage((await usageResponse.json()) as UsageData);
      }
    } catch {
      // ignore transient failures; sections render their empty states
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Local async wrapper so setState only runs after an await (lint-clean).
    const run = async () => {
      await loadAll();
    };
    void run();
    // Poll so usage stays near real-time while the page is open.
    const timer = setInterval(() => {
      void run();
    }, 30_000);
    return () => clearInterval(timer);
  }, [loadAll]);

  return (
    <div className="space-y-6">
      <QuotaOverview usage={usage} loading={loading} />
      <RedeemPanel />
      <MyPricing usage={usage} loading={loading} />
      <ApiKeysPanel
        keys={keys}
        models={models}
        loading={loading}
        onKeysChanged={loadAll}
      />
      <AccountUsage usage={usage} loading={loading} />
    </div>
  );
}
