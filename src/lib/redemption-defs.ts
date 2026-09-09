/**
 * 兑换码系统的纯数据/纯函数部分 —— 无服务端依赖,客户端组件可安全导入。
 * Redis 读写逻辑在 redemption-store.ts(仅服务端)。
 */

export type RedeemRewardKind = "credits" | "plan" | "unlimited";

export type RedemptionCode = {
  /** 规范化后的码(大写字母数字,无分隔符),即存储主键。 */
  code: string;
  /** 批次 id(批量生成时同批同 id)。 */
  batchId: string | null;
  kind: RedeemRewardKind;
  /** kind=credits:额度数量。 */
  credits?: number;
  /** kind=credits:额度有效期(秒);null/undefined = 永久。 */
  creditTtlSeconds?: number | null;
  /** kind=credits 额度类别:paid=付费额度(独立桶),缺省/free=免费额度。 */
  creditCategory?: "free" | "paid";
  /** kind=plan:套餐 id。 */
  planId?: string;
  /** kind=plan:会员天数;null/undefined = 永久。 */
  planDays?: number | null;
  /** kind=unlimited:无限额度体验时长(秒)。 */
  unlimitedSeconds?: number;
  /** 总兑换次数上限;0 = 不限。 */
  maxRedemptions: number;
  /** 每用户限兑次数(>=1)。 */
  perUserLimit: number;
  /** 码本身的有效期(ms epoch);null = 永不过期。 */
  expiresAt: number | null;
  status: "active" | "disabled";
  /** 备注(活动名称等,仅后台可见)。 */
  note: string;
  createdBy: string;
  createdAt: number;
};

export type RedemptionRecord = {
  id: string;
  code: string;
  batchId: string | null;
  userId: string;
  userEmail: string;
  userDisplayName: string;
  kind: RedeemRewardKind;
  /** kind=credits:发放的额度与到期时间(兑换时确定)。 */
  credits?: number;
  creditExpiresAt?: number | null;
  /** kind=credits 额度类别:paid=付费额度,缺省/free=免费额度。 */
  creditCategory?: "free" | "paid";
  /** kind=plan:发放的套餐与天数,以及被覆盖的原套餐(撤销时恢复)。 */
  planId?: string;
  planDays?: number | null;
  prevPlan?: { planId: string; expiresAt: number | null } | null;
  /** kind=unlimited:体验时长与到期时间(兑换时确定,可叠加顺延)。 */
  unlimitedSeconds?: number;
  unlimitedUntil?: number;
  redeemedAt: number;
  /** 兑换时的客户端 IP(风控用)。 */
  ip: string;
  status: "active" | "revoked";
  revokedAt?: number;
  revokedBy?: string;
  /** 撤销方式与结果说明。 */
  revokeNote?: string;
};

/** 去掉分隔符并大写规范化,用户输入带不带横杠/空格都能匹配。 */
export function normalizeRedeemCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

/** 展示用分组:TELOSABCD… -> TELOS-ABCD-…(每 4 位一组)。 */
export function formatCodeForDisplay(code: string): string {
  const normalized = normalizeRedeemCode(code);
  return normalized.replace(/(.{4})/g, "$1-").replace(/-$/, "");
}

/** 时长的人性化描述:60 -> 1分钟,3600 -> 1小时,86400 -> 1天。 */
export function formatDurationSeconds(seconds: number): string {
  if (seconds <= 0) return "永久";
  if (seconds % 86400 === 0) return `${seconds / 86400} 天`;
  if (seconds % 3600 === 0) return `${seconds / 3600} 小时`;
  if (seconds % 60 === 0) return `${seconds / 60} 分钟`;
  if (seconds >= 86400) return `${(seconds / 86400).toFixed(1)} 天`;
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(1)} 小时`;
  if (seconds >= 60) return `${Math.floor(seconds / 60)} 分钟`;
  return `${seconds} 秒`;
}

export const REDEEM_KIND_LABELS: Record<RedeemRewardKind, string> = {
  credits: "额度",
  plan: "会员",
  unlimited: "无限体验卡",
};

/** 码内容摘要(列表展示用)。 */
export const REDEEM_CREDIT_CATEGORY_LABELS: Record<"free" | "paid", string> = {
  free: "免费额度",
  paid: "付费额度",
};

export function describeCode(code: RedemptionCode): string {
  if (code.kind === "credits") {
    const ttl = code.creditTtlSeconds;
    return `${code.creditCategory === "paid" ? "付费" : "免费"} ${code.credits ?? 0} 额度 · ${
      ttl ? `${formatDurationSeconds(ttl)}内有效` : "永久"
    }`;
  }
  if (code.kind === "plan") {
    return `会员 ${code.planId ?? ""} · ${
      code.planDays ? `${code.planDays} 天` : "永久"
    }`;
  }
  return `无限额度 · ${formatDurationSeconds(code.unlimitedSeconds ?? 0)}`;
}

/** 记录内容摘要(列表展示用)。 */
export function describeRecord(record: RedemptionRecord): string {
  if (record.kind === "credits") {
    return `${record.creditCategory === "paid" ? "付费 " : ""}${record.credits ?? 0} 额度${
      record.creditExpiresAt ? "(限时)" : "(永久)"
    }`;
  }
  if (record.kind === "plan") {
    return `会员 ${record.planId ?? ""} · ${
      record.planDays ? `${record.planDays} 天` : "永久"
    }`;
  }
  return `无限额度 · ${formatDurationSeconds(record.unlimitedSeconds ?? 0)}`;
}

/** 管理后台创建表单里的额度有效期预设(秒)。 */
export const CREDIT_TTL_PRESETS = [
  { value: 0, label: "永久" },
  { value: 60, label: "1 分钟(闪兑活动)" },
  { value: 600, label: "10 分钟" },
  { value: 3600, label: "1 小时" },
  { value: 86400, label: "1 天" },
  { value: 7 * 86400, label: "7 天" },
  { value: 30 * 86400, label: "30 天" },
] as const;

/** 无限体验卡时长预设(秒)。 */
export const UNLIMITED_DURATION_PRESETS = [
  { value: 60, label: "1 分钟(演示)" },
  { value: 3600, label: "1 小时" },
  { value: 3 * 3600, label: "3 小时" },
  { value: 86400, label: "1 天" },
] as const;

/** 码本身有效期预设(秒,0 = 永不过期)。 */
export const CODE_EXPIRY_PRESETS = [
  { value: 0, label: "永不过期" },
  { value: 3600, label: "1 小时" },
  { value: 86400, label: "1 天" },
  { value: 7 * 86400, label: "7 天" },
  { value: 30 * 86400, label: "30 天" },
] as const;
