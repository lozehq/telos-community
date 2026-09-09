import {
  countEarlyMembers,
  countUsers,
  countUsersCreatedSince,
  findUsersByIds,
  listUsersForAdmin,
  type AdminUserListItem,
} from "@/lib/user-store";
import {
  getKeyAudit,
  getIpAudit,
  getModelAudit,
  getRecentApiCalls,
  type ApiCallAudit,
  type IpAuditRow,
  type KeyAuditRow,
  type ModelAuditRow,
} from "@/lib/api-audit-store";
import {
  countPosts,
  countPostsCreatedSince,
  countWorks,
  listPosts,
  listWorks,
  type CommunityPostRecord,
  type CommunityWorkRecord,
} from "@/lib/content-store";
import {
  getAnalyticsOverview,
  type AnalyticsOverview,
} from "@/lib/analytics-store";
import { getUpstreamConfig, getPriceMultiplier } from "@/lib/api-config-store";
import { getModelConfigs } from "@/lib/api-config-store";
import { basePriceFor } from "@/data/api-models";
import { getModelCards, type ModelCardView } from "@/lib/models-view";
import {
  getDailyUsage,
  getQuota,
  getPaidQuota,
  getUserDailyUsage,
  getSiteDailyStats,
  getSiteModelDailyUsage,
  type SiteDailyStats,
} from "@/lib/quota-store";
import { listUserApiKeys } from "@/lib/api-key-store";
import { getAccountRate } from "@/lib/usage-rate-store";
import {
  getKeyIpAssociations,
  getKeyIpBreakdown,
  getKeyIpCount,
  type KeyIpRow,
} from "@/lib/api-audit-store";
import { listBannedIps, type BannedIpRow } from "@/lib/ip-access-store";
import {
  getAccountPlanAssignment,
  getAccountPlanUsage,
  type PlanWindowUsage,
} from "@/lib/member-plan-store";
import { lookupGeo } from "@/lib/geoip";
import {
  getDeviceFlagsMap,
  getIpSeenRange,
  getIpUserCountMap,
  getIpUserIds,
  getUserDeviceIds,
  getUserIps,
  isAssocMigrated,
  listAssociatedDevices,
  listAssociatedIps,
  getDeviceUserIds,
  markAssocMigrated,
  recordAssociation,
} from "@/lib/assoc-store";
import { getIpIntelMap, type IpIntel } from "@/lib/ip-intel";

export type AdminDashboardStats = {
  totalUsers: number;
  earlyMembers: number;
  newUsersLast7Days: number;
  totalPosts: number;
  newPostsLast7Days: number;
  totalWorks: number;
  analytics: AnalyticsOverview;
};

export async function getAdminDashboardStats(): Promise<AdminDashboardStats> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [
    totalUsers,
    earlyMembers,
    newUsersLast7Days,
    totalPosts,
    newPostsLast7Days,
    totalWorks,
    analytics,
  ] = await Promise.all([
    countUsers(),
    countEarlyMembers(),
    countUsersCreatedSince(sevenDaysAgo),
    countPosts(),
    countPostsCreatedSince(sevenDaysAgo),
    countWorks(),
    getAnalyticsOverview({ recentLimit: 20 }),
  ]);

  return {
    totalUsers,
    earlyMembers,
    newUsersLast7Days,
    totalPosts,
    newPostsLast7Days,
    totalWorks,
    analytics,
  };
}

export async function getAdminUsers(): Promise<AdminUserListItem[]> {
  return listUsersForAdmin();
}

/* ------------------------------------------------------------------------ */
/* 经营大盘(Business Overview)                                               */
/* ------------------------------------------------------------------------ */

export type BusinessOverview = {
  /** 今日:调用/Token/消耗/缓存/状态码分布。 */
  today: SiteDailyStats;
  /** 昨日(环比基准)。 */
  yesterday: { calls: number; tokens: number; cost: number };
  /** 今日 Token 拆解(输入/输出/缓存命中)。 */
  todaySplit: { inputTokens: number; outputTokens: number; cachedTokens: number };
  /** 今日毛利:用户扣费 vs 上游真实成本估算(按厂商基准价),null = 今日无消耗。 */
  margin: { charged: number; upstreamCost: number; marginPct: number } | null;
  /** 今日缓存命中为平台节省的金额(按平台售价的 输入价-缓存价 差值估算)。 */
  cacheSavingsToday: number;
};

const EMPTY_SITE_DAY: SiteDailyStats = {
  day: "",
  label: "今天",
  calls: 0,
  tokens: 0,
  cost: 0,
  cached: 0,
  status: {},
};

/**
 * 经营大盘聚合:今日 vs 昨日环比、今日毛利(扣费 - 上游基准成本)、缓存节省。
 * 上游成本按厂商基准价(base anchor)× 当日 per-model 入/出/缓存 token 估算。
 */
export async function getBusinessOverview(): Promise<BusinessOverview> {
  const [daily, models] = await Promise.all([
    getSiteDailyStats(2),
    getModelConfigs(),
  ]);
  const today = daily[1] ?? EMPTY_SITE_DAY;
  const yesterdayDay = daily[0];
  const yesterday = {
    calls: yesterdayDay?.calls ?? 0,
    tokens: yesterdayDay?.tokens ?? 0,
    cost: yesterdayDay?.cost ?? 0,
  };

  const usageRows = await getSiteModelDailyUsage(models.map((m) => m.id));
  const modelById = new Map(models.map((m) => [m.id, m]));

  let charged = 0;
  let upstreamCost = 0;
  let cacheSavings = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;
  for (const row of usageRows) {
    if (row.cost <= 0 && row.inputTokens <= 0 && row.outputTokens <= 0) {
      continue;
    }
    const model = modelById.get(row.id);
    const fallback = basePriceFor(row.id);
    const baseIn = model?.baseInputPrice ?? fallback.inputPrice;
    const baseOut = model?.baseOutputPrice ?? fallback.outputPrice;
    const baseCache = model?.baseCachePrice ?? fallback.cachePrice;
    charged += row.cost;
    inputTokens += row.inputTokens;
    outputTokens += row.outputTokens;
    cachedTokens += row.cachedTokens;
    upstreamCost +=
      (row.inputTokens * baseIn +
        row.outputTokens * baseOut +
        row.cachedTokens * baseCache) /
      1_000_000;
    // 缓存节省:命中缓存的 token 若按输入价计费应收 X,实收缓存价 Y,省 X-Y。
    // 缓存省钱被关闭的模型无折扣可言,不计入节省。
    if (model && model.cacheEnabled !== false && row.cachedTokens > 0) {
      const inputPrice = model.inputPrice ?? 0;
      const cachePrice = model.cachePrice ?? 0;
      if (inputPrice > cachePrice) {
        cacheSavings += (row.cachedTokens / 1_000_000) * (inputPrice - cachePrice);
      }
    }
  }

  return {
    today,
    yesterday,
    todaySplit: { inputTokens, outputTokens, cachedTokens },
    margin:
      charged > 0
        ? {
            charged,
            upstreamCost,
            marginPct: (1 - upstreamCost / charged) * 100,
          }
        : null,
    cacheSavingsToday: cacheSavings,
  };
}

/* ------------------------------------------------------------------------ */
/* 统一账号中心(Accounts Center)                                             */
/* ------------------------------------------------------------------------ */

/**
 * 账号中心列表行:一个账号的所有关键指标 —— 身份、套餐+有效期、免费额度、
 * 周期用量、倍率、密钥数、独立 IP/设备数、近 7 日用量。把原先散落在
 * API中心/密钥与IP/用户与内容 三个页面的账号信息合并到一处。
 */
export type AdminAccountRow = {
  userId: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  banned: boolean;
  banReason: string;
  /** 付费账号标记:豁免速度类限制(额度照扣)。 */
  paid: boolean;
  createdAt: string;
  planId: string;
  planDaysRemaining: number | null;
  planExpired: boolean;
  limitCredits: number;
  usedCredits: number;
  remainingCredits: number;
  /** 付费额度(充值余额):剩余 / 充值总额 / 已用。 */
  paidRemaining: number;
  paidLimit: number;
  paidUsed: number;
  windows: {
    h5: PlanWindowUsage;
    week: PlanWindowUsage;
    month: PlanWindowUsage;
  };
  usageRate: number;
  keyCount: number;
  ipCount: number;
  deviceCount: number;
  calls7d: number;
  tokens7d: number;
  cost7d: number;
};

type AccountRowSource = {
  quota: { limitCredits: number; usedCredits: number; remainingCredits: number };
  assignment: {
    planId: string;
    daysRemaining: number | null;
    expired: boolean;
  };
  planUsage: {
    windows: {
      h5: PlanWindowUsage;
      week: PlanWindowUsage;
      month: PlanWindowUsage;
    };
  };
  usageRate: number;
  keyCount: number;
  ipCount: number;
  deviceCount: number;
  paidQuota: {
    paidLimitCredits: number;
    paidUsedCredits: number;
    paidRemainingCredits: number;
  };
  daily: Array<{ calls: number; tokens: number; cost: number }>;
};

function toAdminAccountRow(
  user: AdminUserListItem,
  source: AccountRowSource,
): AdminAccountRow {
  return {
    userId: user.id,
    email: user.email,
    displayName: user.displayName,
    isAdmin: user.role === "admin",
    banned: user.banned,
    banReason: user.banReason,
    paid: user.paid,
    createdAt: user.createdAt,
    planId: source.assignment.planId,
    planDaysRemaining: source.assignment.daysRemaining,
    planExpired: source.assignment.expired,
    limitCredits: source.quota.limitCredits,
    usedCredits: source.quota.usedCredits,
    remainingCredits: source.quota.remainingCredits,
    paidRemaining: source.paidQuota.paidRemainingCredits,
    paidLimit: source.paidQuota.paidLimitCredits,
    paidUsed: source.paidQuota.paidUsedCredits,
    windows: source.planUsage.windows,
    usageRate: source.usageRate,
    keyCount: source.keyCount,
    ipCount: source.ipCount,
    deviceCount: source.deviceCount,
    calls7d: source.daily.reduce((sum, day) => sum + day.calls, 0),
    tokens7d: source.daily.reduce((sum, day) => sum + day.tokens, 0),
    cost7d: source.daily.reduce((sum, day) => sum + day.cost, 0),
  };
}

async function loadAccountRowSource(userId: string): Promise<AccountRowSource> {
  const [quota, paidQuota, assignment, planUsage, usageRate, keys, ips, devices, daily] =
    await Promise.all([
      getQuota(userId),
      getPaidQuota(userId),
      getAccountPlanAssignment(userId),
      getAccountPlanUsage(userId),
      getAccountRate(userId),
      listUserApiKeys(userId),
      getUserIps(userId),
      getUserDeviceIds(userId),
      getUserDailyUsage(userId, 7),
    ]);
  return {
    quota,
    paidQuota,
    assignment,
    planUsage,
    usageRate,
    keyCount: keys.length,
    ipCount: ips.length,
    deviceCount: devices.length,
    daily,
  };
}

/** 账号中心总览:全部账号的聚合行,按近 7 日消耗降序(烧钱最多的排最前)。 */
export async function getAccountsOverview(): Promise<AdminAccountRow[]> {
  const users = await listUsersForAdmin();
  const rows = await Promise.all(
    users.map(async (user) =>
      toAdminAccountRow(user, await loadAccountRowSource(user.id)),
    ),
  );
  rows.sort((a, b) => b.cost7d - a.cost7d);
  return rows;
}

/** 一个与某 IP / 设备指纹关联的账号(用于详情抽屉展开"到底是哪些账号")。 */
export type LinkedAccount = {
  id: string;
  displayName: string;
  email: string;
  banned: boolean;
  /** 是否为当前正在查看的账号本身。 */
  isSelf: boolean;
};

/** 账号详情抽屉:列表行 + 密钥明细 + 最近 IP + 设备指纹 + 近 10 条调用 + 风险摘要。 */
export type AdminAccountDetail = {
  account: AdminAccountRow;
  keys: Array<{
    keyId: string;
    prefix: string;
    name: string;
    createdAt: string;
    lastUsedAt: string | null;
    revoked: boolean;
    ipCount: number;
    totalCalls: number;
    totalCost: number;
  }>;
  recentIps: Array<{
    ip: string;
    firstSeen: number | null;
    lastSeen: number | null;
    /** 该账号在此 IP 上的关联事件次数(区分"常驻"与"路过")。 */
    calls: number;
    /** 此 IP 上出现过的账号总数(>1 = 共用出口)。 */
    accountCount: number;
    /** 此 IP 上出现过的具体账号(含本账号,本账号排最前)。 */
    accounts: LinkedAccount[];
    geo: { country: string; region: string; city: string } | null;
  }>;
  devices: Array<{
    fingerprint: string;
    accountCount: number;
    flags: string[];
    /** 用过此设备指纹的具体账号(含本账号,本账号排最前)。 */
    accounts: LinkedAccount[];
  }>;
  recentCalls: ApiCallAudit[];
  risk: {
    maxAccountsOnIp: number;
    maxAccountsOnDevice: number;
    hopping: boolean;
  };
};

export async function getAccountDetail(
  userId: string,
): Promise<AdminAccountDetail | null> {
  const users = await listUsersForAdmin();
  const user = users.find((item) => item.id === userId);
  if (!user) return null;

  const [source, keys, ips, devices, keyAudit, recent] = await Promise.all([
    loadAccountRowSource(userId),
    listUserApiKeys(userId),
    getUserIps(userId),
    getUserDeviceIds(userId),
    getKeyAudit(),
    getRecentApiCalls(1000),
  ]);
  const auditByKeyId = new Map(keyAudit.map((row) => [row.keyId, row]));

  // 密钥明细:每把密钥的累计用量 + 独立 IP 数(泄露排查)。
  const keyRows = await Promise.all(
    keys.map(async (key) => {
      const audit = auditByKeyId.get(key.keyId);
      return {
        keyId: key.keyId,
        prefix: key.prefix,
        name: key.name,
        createdAt: key.createdAt,
        lastUsedAt: key.lastUsedAt,
        revoked: key.revoked,
        ipCount: await getKeyIpCount(key.keyId),
        totalCalls: audit?.count ?? 0,
        totalCost: audit?.cost ?? 0,
      };
    }),
  );
  keyRows.sort((a, b) => b.totalCost - a.totalCost);

  // 最近 IP:先取每个 IP 的首末次时间、本账号事件数、以及此 IP 上出现过的账号 id。
  const ipRaw = await Promise.all(
    ips.map(async (ip) => {
      const [seen, countMap, ipUserIds] = await Promise.all([
        getIpSeenRange(ip),
        getIpUserCountMap(ip),
        getIpUserIds(ip),
      ]);
      return {
        ip,
        firstSeen: seen.firstSeen,
        lastSeen: seen.lastSeen,
        calls: countMap.get(userId) ?? 0,
        userIds: ipUserIds,
      };
    }),
  );

  // 设备指纹:用过它的账号 id + 自动化/无头环境标记。
  const flagsMap = await getDeviceFlagsMap(devices);
  const deviceRaw = await Promise.all(
    devices.map(async (fingerprint) => ({
      fingerprint,
      userIds: await getDeviceUserIds(fingerprint),
      flags: flagsMap.get(fingerprint) ?? [],
    })),
  );

  // 一次性解析所有关联账号的显示名/邮箱/封禁态(避免逐条查库),本账号排最前。
  const linkedUsers = await findUsersByIds([
    ...ipRaw.flatMap((row) => row.userIds),
    ...deviceRaw.flatMap((row) => row.userIds),
  ]);
  const toLinkedAccounts = (ids: string[]): LinkedAccount[] =>
    ids
      .map((id) => {
        const linked = linkedUsers.get(id);
        return {
          id,
          displayName: linked?.displayName ?? "(未知账号)",
          email: linked?.email ?? "",
          banned: Boolean(linked?.banned),
          isSelf: id === userId,
        };
      })
      .sort((a, b) =>
        a.isSelf
          ? -1
          : b.isSelf
            ? 1
            : a.displayName.localeCompare(b.displayName),
      );

  const ipRows = ipRaw.map((row) => ({
    ip: row.ip,
    firstSeen: row.firstSeen,
    lastSeen: row.lastSeen,
    calls: row.calls,
    accountCount: row.userIds.length,
    accounts: toLinkedAccounts(row.userIds),
    geo: lookupGeo(row.ip),
  }));
  ipRows.sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
  const recentIps = ipRows.slice(0, 10);

  const deviceRows = deviceRaw.map((row) => ({
    fingerprint: row.fingerprint,
    accountCount: row.userIds.length,
    accounts: toLinkedAccounts(row.userIds),
    flags: row.flags,
  }));

  const recentCalls = recent
    .filter((call) => call.userId === userId)
    .slice(0, 10);

  return {
    account: toAdminAccountRow(user, source),
    keys: keyRows,
    recentIps,
    devices: deviceRows,
    recentCalls,
    risk: {
      maxAccountsOnIp: ipRows.reduce((max, row) => Math.max(max, row.accountCount), 0),
      maxAccountsOnDevice: deviceRows.reduce(
        (max, row) => Math.max(max, row.accountCount),
        0,
      ),
      hopping: ips.length >= 3,
    },
  };
}

/** 总览页快捷面板的轻量统计:封禁数、套餐分布、即将到期的会员数。 */
export type AdminQuickStats = {
  bannedUsers: number;
  bannedIps: number;
  planCounts: Record<string, number>;
  /** 7 天内到期的付费套餐账号数(需要续期关注) */
  expiringSoon: number;
};

export async function getAdminQuickStats(): Promise<AdminQuickStats> {
  const [users, bannedIpRows] = await Promise.all([
    listUsersForAdmin(),
    listBannedIps([]),
  ]);
  let bannedUsers = 0;
  let expiringSoon = 0;
  const planCounts: Record<string, number> = {};
  await Promise.all(
    users.map(async (user) => {
      if (user.banned) bannedUsers += 1;
      const assignment = await getAccountPlanAssignment(user.id);
      planCounts[assignment.planId] = (planCounts[assignment.planId] ?? 0) + 1;
      if (
        assignment.planId !== "free" &&
        !assignment.expired &&
        assignment.daysRemaining !== null &&
        assignment.daysRemaining <= 7
      ) {
        expiringSoon += 1;
      }
    }),
  );
  return {
    bannedUsers,
    bannedIps: bannedIpRows.length,
    planCounts,
    expiringSoon,
  };
}

export async function getAdminPosts(): Promise<CommunityPostRecord[]> {
  return listPosts({ limit: 100 });
}

export async function getAdminWorks(): Promise<CommunityWorkRecord[]> {
  return listWorks({ limit: 100 });
}

export type AdminApiOverview = {
  upstreamConfigured: boolean;
  upstreamBaseUrl: string;
  modelCount: number;
  enabledModelCount: number;
  models: ModelCardView[];
  dailyTokens: number;
  dailyCost: number;
  priceMultiplier: number;
};

/**
 * Aggregate for the /admin/api page: upstream status, model catalog (with
 * pricing + health), the platform price multiplier, and today's site-wide
 * token/cost usage.
 */
export async function getAdminApiOverview(): Promise<AdminApiOverview> {
  const [upstream, models, daily, priceMultiplier] = await Promise.all([
    getUpstreamConfig(),
    getModelCards({ enabledOnly: false }),
    getDailyUsage(),
    getPriceMultiplier(),
  ]);

  return {
    upstreamConfigured: Boolean(upstream.baseUrl && upstream.apiKey),
    upstreamBaseUrl: upstream.baseUrl,
    modelCount: models.length,
    enabledModelCount: models.filter((model) => model.enabled).length,
    models,
    dailyTokens: daily.tokens,
    dailyCost: daily.cost,
    priceMultiplier,
  };
}

/** Owner (email/displayName) attached to an audit row for readable display. */
type WithOwner = { email: string; displayName: string };

export type ApiUsageAudit = {
  totals: { calls: number; totalTokens: number; cost: number };
  keys: Array<KeyAuditRow & WithOwner>;
  ips: IpAuditRow[];
  models: ModelAuditRow[];
  recent: Array<ApiCallAudit & WithOwner>;
};

/**
 * Aggregate for the /admin/api-usage page: complete lifetime totals per API
 * key, per client IP, and per model, plus the most recent individual calls —
 * each enriched with the owning user's email/name for readability.
 */
export async function getApiUsageAudit(): Promise<ApiUsageAudit> {
  const [keys, ips, models, recent] = await Promise.all([
    getKeyAudit(),
    getIpAudit(),
    getModelAudit(),
    getRecentApiCalls(300),
  ]);

  const userIds = [
    ...new Set(
      [...keys.map((k) => k.userId), ...recent.map((r) => r.userId)].filter(
        Boolean,
      ),
    ),
  ];
  const usersById = await findUsersByIds(userIds);
  const ownerFor = (userId: string): WithOwner => {
    const user = usersById.get(userId);
    return {
      email: user?.email ?? "",
      displayName: user?.displayName ?? "",
    };
  };

  // Lifetime totals summed from the per-model aggregates (exact, never capped).
  const totals = models.reduce(
    (acc, model) => ({
      calls: acc.calls + model.count,
      totalTokens: acc.totalTokens + model.totalTokens,
      cost: acc.cost + model.cost,
    }),
    { calls: 0, totalTokens: 0, cost: 0 },
  );

  return {
    totals,
    keys: keys.map((row) => ({ ...row, ...ownerFor(row.userId) })),
    ips,
    models,
    recent: recent.map((row) => ({ ...row, ...ownerFor(row.userId) })),
  };
}

/* ------------------------------------------------------------------------ */
/* 密钥-IP 管理台(Key Access)                                                */
/* ------------------------------------------------------------------------ */

/** One account row: identity + quota + how many API keys it owns. */
export type AccountAccessRow = {
  userId: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  keyCount: number;
  limitCredits: number;
  usedCredits: number;
  remainingCredits: number;
  usageRate: number;
};

/** One API key row with its distinct-IP count and usage totals. */
export type KeyAccessRow = {
  keyId: string;
  keyPrefix: string;
  name: string;
  ownerUserId: string;
  ownerEmail: string;
  ownerDisplayName: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
  ipCount: number;
  totalCalls: number;
  totalCost: number;
};

export type KeyAccessOverview = {
  accounts: AccountAccessRow[];
  keys: KeyAccessRow[];
  bannedIps: BannedIpRow[];
};

/**
 * Aggregate for the key-access admin view: every account with its quota and
 * key count, every API key with its distinct-IP count, and the current ban
 * list. This is the "who is using my shared keys, from how many IPs" console.
 */
export async function getKeyAccessOverview(): Promise<KeyAccessOverview> {
  const users = await listUsersForAdmin();

  // Per-account: quota + keys.
  const accounts: AccountAccessRow[] = [];
  const allKeys: KeyAccessRow[] = [];
  const keyAudit = await getKeyAudit();
  const auditByKeyId = new Map(keyAudit.map((row) => [row.keyId, row]));

  for (const user of users) {
    const [quota, keys, usageRate] = await Promise.all([
      getQuota(user.id),
      listUserApiKeys(user.id),
      getAccountRate(user.id),
    ]);
    accounts.push({
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      isAdmin: user.role === "admin",
      keyCount: keys.length,
      limitCredits: quota.limitCredits,
      usedCredits: quota.usedCredits,
      remainingCredits: quota.remainingCredits,
      usageRate,
    });

    for (const key of keys) {
      const audit = auditByKeyId.get(key.keyId);
      const ipCount = await getKeyIpCount(key.keyId);
      allKeys.push({
        keyId: key.keyId,
        keyPrefix: key.prefix,
        name: key.name,
        ownerUserId: user.id,
        ownerEmail: user.email,
        ownerDisplayName: user.displayName,
        createdAt: key.createdAt,
        lastUsedAt: key.lastUsedAt,
        revoked: key.revoked,
        ipCount,
        totalCalls: audit?.count ?? 0,
        totalCost: audit?.cost ?? 0,
      });
    }
  }

  allKeys.sort((a, b) => b.totalCost - a.totalCost);
  const bannedIps = await listBannedIps(allKeys.map((k) => k.keyId));

  return { accounts, keys: allKeys, bannedIps };
}

/** Per-IP usage detail for one key, enriched with geolocation. */
export type KeyIpDetailRow = KeyIpRow & {
  geo: { country: string; region: string; city: string } | null;
};

export async function getKeyAccessDetail(
  keyId: string,
): Promise<{ keyId: string; ips: KeyIpDetailRow[] }> {
  const ips = await getKeyIpBreakdown(keyId);
  const enriched = ips.map((row) => ({
    ...row,
    geo: lookupGeo(row.ip),
  }));
  return { keyId, ips: enriched };
}

/* ------------------------------------------------------------------------ */
/* 关联风控(Account Association)                                             */
/* ------------------------------------------------------------------------ */

/** One account inside an IP group / cluster on the association console. */
export type AssocAccountRow = {
  userId: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  banned: boolean;
  createdAt: string;
  /** Distinct IPs this account has used (≥3 = IP hopping). */
  ipCount: number;
  /** Distinct device fingerprints this account has used. */
  deviceCount: number;
  /**
   * Times this account was seen on the IP of the current row (IP view only;
   * 0 in clusters). Separates "lives on this IP" from "one-off drive-by".
   */
  callsOnIp: number;
};

/** One IP group: every account seen on this IP + activity + ban state. */
export type IpAssocGroup = {
  ip: string;
  accounts: AssocAccountRow[];
  apiCalls: number;
  apiCost: number;
  firstSeen: number | null;
  lastSeen: number | null;
  banned: boolean;
  banReason: string;
  geo: { country: string; region: string; city: string } | null;
  /** VPN/proxy/Tor/datacenter intel (enriched for risky IPs, else null). */
  intel: IpIntel | null;
  /**
   * false = every account link on this IP is weak (one-off / shared public
   * exit — possible coincidence); true = corroborated (mass-registration or
   * repeated usage). Weak groups never merge into clusters.
   */
  edgeStrong: boolean;
  /**
   * True when admin-key traffic was also seen on this IP. Shown as a small
   * marker only — admins are operators (and their keys may be shared), never
   * association suspects, so they are excluded from the account list itself.
   */
  adminSeen: boolean;
};

/**
 * One association cluster: accounts merged by ANY shared signal (same IP OR
 * same device fingerprint). This is the union-find view that catches rings
 * whose members never share an IP at the same time.
 */
export type AssocCluster = {
  id: string;
  accounts: AssocAccountRow[];
  ips: string[];
  deviceCount: number;
  apiCalls: number;
  apiCost: number;
  flags: string[];
  /** 0-100 confidence that this cluster is a real ring (see scoring below). */
  confidence: number;
  /** Human-readable evidence that links these accounts, for admin review. */
  evidence: string[];
};

export type AssocOverview = {
  groups: IpAssocGroup[];
  clusters: AssocCluster[];
  stats: {
    totalIps: number;
    multiAccountIps: number;
    linkedAccounts: number;
    bannedIps: number;
    bannedUsers: number;
    totalClusters: number;
    multiAccountClusters: number;
    /** Clusters scoring >= 60 on the confidence scale (high-suspicion rings). */
    highRiskClusters: number;
    vpnLikeIps: number;
    hoppingAccounts: number;
  };
};

/**
 * Replay historical audit data into the association index once, so the console
 * shows existing rings immediately after deployment instead of starting empty.
 */
async function backfillAssociations(): Promise<void> {
  if (await isAssocMigrated()) return;
  await markAssocMigrated();
  try {
    const [recent, keyPairs] = await Promise.all([
      getRecentApiCalls(5000),
      getKeyIpAssociations(),
    ]);
    for (const call of recent) {
      if (call.userId && call.ip) {
        await recordAssociation(call.userId, call.ip);
      }
    }
    for (const pair of keyPairs) {
      await recordAssociation(pair.userId, pair.ip);
    }
  } catch (error) {
    console.warn("[admin] association backfill failed", error);
  }
}

/** Union-find over account ids: merge accounts that share ANY signal. */
class AccountUnionFind {
  private parent = new Map<string, string>();

  find(id: string): string {
    let root = this.parent.get(id) ?? id;
    if (root !== id) {
      root = this.find(root);
      this.parent.set(id, root);
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }

  /** Union a whole group of accounts that share one signal (IP/device). */
  unionAll(ids: string[]): void {
    for (let i = 1; i < ids.length; i += 1) {
      this.union(ids[0], ids[i]);
    }
  }
}

/** Detect sequential email patterns inside a cluster (zcj001@, zcj002@…). */
function hasSequentialEmails(emails: string[]): boolean {
  const buckets = new Map<string, number>();
  for (const email of emails) {
    const match = /^([a-zA-Z]+)\d{2,}@(.+)$/.exec(email);
    if (!match) continue;
    const key = `${match[1].toLowerCase()}*@${match[2].toLowerCase()}`;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
    if (buckets.get(key)! >= 2) return true;
  }
  return false;
}

/**
 * Aggregate for the /admin/assoc risk console: every IP that touched an
 * account, grouped with the accounts on it, its API volume, geo, and ban
 * state — plus union-find clusters that merge accounts sharing ANY signal
 * (IP or device fingerprint), so rings rotating IPs over VPN still collapse
 * into one cluster. Sorted so the busiest multi-account groups surface first.
 */
export async function getAssocOverview(): Promise<AssocOverview> {
  await backfillAssociations();

  const [ips, devices, ipAudit, bannedRows] = await Promise.all([
    listAssociatedIps(),
    listAssociatedDevices(),
    getIpAudit(),
    listBannedIps([]),
  ]);
  const auditByIp = new Map(ipAudit.map((row) => [row.ip, row]));
  const bannedByIp = new Map(
    bannedRows
      .filter((row) => row.scope === "global")
      .map((row) => [row.ip, row.reason]),
  );

  // Resolve IP -> accounts and device -> accounts maps.
  const userIdsByIp = new Map<string, string[]>();
  const allUserIds = new Set<string>();
  for (const ip of ips) {
    const userIds = await getIpUserIds(ip);
    userIdsByIp.set(ip, userIds);
    for (const userId of userIds) allUserIds.add(userId);
  }
  const userIdsByDevice = new Map<string, string[]>();
  for (const device of devices) {
    const userIds = await getDeviceUserIds(device);
    userIdsByDevice.set(device, userIds);
    for (const userId of userIds) allUserIds.add(userId);
  }
  // Environment flags per device (webdriver / headless / software-GL…).
  const deviceFlagsMap = await getDeviceFlagsMap(devices);
  const usersById = await findUsersByIds([...allUserIds]);

  // Admins are operators, not abuse suspects: they (or their shared/test keys)
  // touch hundreds of IPs, which would otherwise put them in every IP group
  // and collapse unrelated users into one giant false cluster. They are
  // excluded from every association view; IP groups only carry an
  // `adminSeen` marker so their key traffic stays traceable.
  const isAdminId = (userId: string): boolean => {
    const user = usersById.get(userId);
    return Boolean(user && user.role === "admin");
  };
  const nonAdminIds = (userIds: string[]): string[] =>
    userIds.filter((userId) => !isAdminId(userId));

  // Per-account signal breadth (how many IPs / devices this account used).
  const ipCountByUser = new Map<string, number>();
  const deviceCountByUser = new Map<string, number>();
  await Promise.all(
    [...allUserIds].map(async (userId) => {
      const [userIps, userDevices] = await Promise.all([
        getUserIps(userId),
        getUserDeviceIds(userId),
      ]);
      ipCountByUser.set(userId, userIps.length);
      deviceCountByUser.set(userId, userDevices.length);
    }),
  );

  // Per-(ip, account) association-event counts: the edge-strength signal that
  // separates "lives on this IP" from "passed through a shared exit once".
  const countMapByIp = new Map<string, Map<string, number>>();
  await Promise.all(
    ips.map(async (ip) => {
      countMapByIp.set(ip, await getIpUserCountMap(ip));
    }),
  );

  const toAccountRow = (
    userId: string,
    callsOnIp = 0,
  ): AssocAccountRow | null => {
    const user = usersById.get(userId);
    if (!user) return null;
    return {
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      isAdmin: user.role === "admin",
      banned: Boolean(user.banned),
      createdAt: user.createdAt,
      ipCount: ipCountByUser.get(userId) ?? 0,
      deviceCount: deviceCountByUser.get(userId) ?? 0,
      callsOnIp,
    };
  };

  // IP intel for the risky rows only (multi-account IPs, admins excluded),
  // cache-first and bounded so page loads stay fast and the free lookup quota
  // is preserved.
  const multiAccountIpList = ips.filter(
    (ip) => nonAdminIds(userIdsByIp.get(ip) ?? []).length > 1,
  );
  const intelByIp = await getIpIntelMap(multiAccountIpList, { maxLive: 20 });

  /* ---------------- 边分级(强信号合并,弱信号只展示) ---------------- */
  // A shared IP alone is WEAK — offices, campus NAT and carrier gateways all
  // share exits. It upgrades to MEDIUM only with corroboration:
  //   - mass-registration: 5+ accounts on one IP (farm pattern), or
  //   - shared-usage: every linked account was seen on this IP >= 5 times.
  // Device-fingerprint links are STRONG and always merge (handled below).
  const mediumIps = new Set<string>();
  for (const [ip, userIds] of userIdsByIp) {
    const memberIds = nonAdminIds(userIds);
    if (memberIds.length < 2) continue;
    const counts = countMapByIp.get(ip);
    const minCount = Math.min(
      ...memberIds.map((userId) => counts?.get(userId) ?? 0),
    );
    if (memberIds.length >= 5 || minCount >= 5) {
      mediumIps.add(ip);
    }
  }

  /* ---------------- IP 分组视图 ---------------- */
  const groups: IpAssocGroup[] = [];
  for (const ip of ips) {
    const counts = countMapByIp.get(ip);
    const memberIds = userIdsByIp.get(ip) ?? [];
    // Admins are excluded from the account list: their (possibly shared) key
    // traffic would otherwise put them in every IP group and look like a
    // false association. Their presence is kept as a separate marker.
    const adminSeen = memberIds.some((userId) => isAdminId(userId));
    const accounts = memberIds
      .filter((userId) => !isAdminId(userId))
      .map((userId) => toAccountRow(userId, counts?.get(userId) ?? 0))
      .filter((row): row is AssocAccountRow => row !== null);
    if (accounts.length === 0) continue;
    accounts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const audit = auditByIp.get(ip);
    const seen = await getIpSeenRange(ip);
    groups.push({
      ip,
      accounts,
      apiCalls: audit?.count ?? 0,
      apiCost: audit?.cost ?? 0,
      firstSeen: seen.firstSeen,
      lastSeen: seen.lastSeen ?? audit?.lastAt ?? null,
      banned: bannedByIp.has(ip),
      banReason: bannedByIp.get(ip) ?? "",
      geo: lookupGeo(ip),
      intel: intelByIp[ip] ?? null,
      edgeStrong: mediumIps.has(ip),
      adminSeen,
    });
  }

  groups.sort((a, b) => {
    const aMulti = a.accounts.length > 1 ? 1 : 0;
    const bMulti = b.accounts.length > 1 ? 1 : 0;
    if (aMulti !== bMulti) return bMulti - aMulti;
    if (a.accounts.length !== b.accounts.length) {
      return b.accounts.length - a.accounts.length;
    }
    return b.apiCalls - a.apiCalls;
  });

  /* ---------------- 关联簇(并查集:同 IP 或同设备即同簇) ---------------- */
  // Admins never merge clusters and never appear as cluster members (see the
  // isAdminId note above).
  const uf = new AccountUnionFind();
  // Merge only on corroborated IP edges (graded above) and device links —
  // weak IP links never merge clusters on their own.
  for (const ip of mediumIps) {
    uf.unionAll(nonAdminIds(userIdsByIp.get(ip) ?? []));
  }
  for (const userIds of userIdsByDevice.values()) {
    uf.unionAll(nonAdminIds(userIds));
  }

  const clusterMap = new Map<
    string,
    { accountIds: Set<string>; ips: Set<string>; devices: Set<string> }
  >();
  const clusterFor = (userId: string) => {
    const root = uf.find(userId);
    let cluster = clusterMap.get(root);
    if (!cluster) {
      cluster = { accountIds: new Set(), ips: new Set(), devices: new Set() };
      clusterMap.set(root, cluster);
    }
    return cluster;
  };
  for (const [ip, userIds] of userIdsByIp) {
    for (const userId of userIds) {
      if (isAdminId(userId)) continue; // admins never appear as cluster members
      const cluster = clusterFor(userId);
      cluster.accountIds.add(userId);
      cluster.ips.add(ip);
    }
  }
  for (const [device, userIds] of userIdsByDevice) {
    for (const userId of userIds) {
      if (isAdminId(userId)) continue;
      const cluster = clusterFor(userId);
      cluster.accountIds.add(userId);
      cluster.devices.add(device);
    }
  }

  const clusters: AssocCluster[] = [];
  for (const [root, cluster] of clusterMap) {
    const accounts = [...cluster.accountIds]
      .map((userId) => toAccountRow(userId))
      .filter((row): row is AssocAccountRow => row !== null);
    if (accounts.length === 0) continue;
    accounts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const clusterIps = [...cluster.ips];
    let apiCalls = 0;
    let apiCost = 0;
    for (const ip of clusterIps) {
      const audit = auditByIp.get(ip);
      apiCalls += audit?.count ?? 0;
      apiCost += audit?.cost ?? 0;
    }

    // 风险标记
    const flags: string[] = [];
    if (accounts.length >= 5) flags.push("规模化多开团伙");
    else if (accounts.length >= 2) flags.push("多账号关联");
    const sharedDeviceList = [...cluster.devices].filter(
      (device) =>
        (userIdsByDevice.get(device) ?? []).filter((id) => !isAdminId(id))
          .length >= 2,
    );
    if (sharedDeviceList.length > 0) flags.push("同设备多账号");
    if (accounts.some((account) => account.ipCount >= 3)) {
      flags.push("频繁更换 IP");
    }
    const intelFlags = clusterIps
      .map((ip) => intelByIp[ip])
      .filter((intel): intel is IpIntel => Boolean(intel));
    if (intelFlags.some((intel) => intel.vpn || intel.proxy || intel.tor)) {
      flags.push("使用 VPN/代理");
    }
    if (intelFlags.some((intel) => intel.datacenter)) {
      flags.push("机房 IP");
    }
    const sequentialEmails = hasSequentialEmails(
      accounts.map((account) => account.email),
    );
    if (sequentialEmails) flags.push("邮箱连号注册");
    if (apiCost > 100) flags.push("高消耗");
    // 自动化/虚拟机环境:簇内任一设备带 webdriver/无头/软件渲染 标记
    const automationFlags = new Set<string>();
    for (const device of cluster.devices) {
      for (const flag of deviceFlagsMap.get(device) ?? []) {
        automationFlags.add(flag);
      }
    }
    const hasHardAutomation =
      automationFlags.has("webdriver") ||
      automationFlags.has("phantom") ||
      automationFlags.has("selenium");
    if (hasHardAutomation) flags.push("自动化工具环境");
    else if (automationFlags.size > 0) flags.push("虚拟化/无头环境");

    // 置信度评分 + 证据链(按信号强度加权,弱信号单独不成簇)
    const evidence: string[] = [];
    let confidence = 0;
    if (sharedDeviceList.length > 0) {
      confidence += 60;
      evidence.push(`同设备指纹 ×${sharedDeviceList.length}(强信号)`);
    }
    const sharedMediumIps = clusterIps.filter((ip) => mediumIps.has(ip));
    if (sharedMediumIps.length > 0) {
      confidence += Math.min(50, sharedMediumIps.length * 25);
      for (const ip of sharedMediumIps.slice(0, 3)) {
        const n = (userIdsByIp.get(ip) ?? []).filter(
          (id) => !isAdminId(id),
        ).length;
        evidence.push(`共用 IP ${ip}(${n} 个账号)`);
      }
      if (sharedMediumIps.length > 3) {
        evidence.push(`等 ${sharedMediumIps.length} 个共用 IP`);
      }
    }
    if (sequentialEmails) {
      confidence += 15;
      evidence.push("邮箱连号注册");
    }
    const regDays = new Set(
      accounts.map((account) => account.createdAt.slice(0, 10)),
    );
    if (accounts.length >= 2 && regDays.size < accounts.length) {
      confidence += 10;
      evidence.push("同日批量注册");
    }
    if (accounts.some((account) => account.ipCount >= 3)) {
      confidence += 5;
      evidence.push("存在频繁换 IP 账号");
    }
    if (hasHardAutomation) {
      confidence += 25;
      evidence.push("自动化工具环境(强信号)");
    } else if (automationFlags.size > 0) {
      confidence += 10;
      evidence.push("虚拟化/无头环境");
    }
    confidence = Math.min(100, confidence);

    clusters.push({
      id: root.slice(0, 8),
      accounts,
      ips: clusterIps,
      deviceCount: cluster.devices.size,
      apiCalls,
      apiCost,
      flags,
      confidence,
      evidence,
    });
  }
  clusters.sort((a, b) => {
    if (a.accounts.length !== b.accounts.length) {
      return b.accounts.length - a.accounts.length;
    }
    return b.apiCost - a.apiCost;
  });

  const multiAccountIps = groups.filter((g) => g.accounts.length > 1).length;
  const stats = {
    totalIps: groups.length,
    multiAccountIps,
    linkedAccounts: groups
      .filter((g) => g.accounts.length > 1)
      .reduce((sum, g) => sum + g.accounts.length, 0),
    bannedIps: groups.filter((g) => g.banned).length,
    bannedUsers: [...usersById.values()].filter((u) => u.banned).length,
    totalClusters: clusters.length,
    multiAccountClusters: clusters.filter((c) => c.accounts.length > 1).length,
    highRiskClusters: clusters.filter((c) => c.confidence >= 60).length,
    vpnLikeIps: groups.filter(
      (g) => g.intel && (g.intel.vpn || g.intel.proxy || g.intel.tor),
    ).length,
    hoppingAccounts: [...ipCountByUser.entries()].filter(
      ([userId, count]) => count >= 3 && !isAdminId(userId),
    ).length,
  };

  return { groups, clusters, stats };
}
