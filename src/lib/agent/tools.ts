/**
 * 管理后台 AI Agent 的只读工具注册表。
 *
 * 每个工具是一个窄接口:名称 + JSON Schema 参数 + execute()。刻意不提供任意
 * Redis/SQL 查询能力,避免模型执行不可控操作。v1 全部为只读;后续加写入/
 * 管控工具时在此注册,并在路由层加管理员确认交互。
 *
 * 所有输出都经过 Top-N / 截断处理,保护模型上下文。
 */

import {
  getAccountDetail,
  getAccountsOverview,
  getAdminQuickStats,
  getApiUsageAudit,
  getBusinessOverview,
} from "@/lib/admin";
import { getRecentApiCalls } from "@/lib/api-audit-store";
import { getAnalyticsOverview } from "@/lib/analytics-store";
import {
  getEnabledModelConfigs,
  getModelConfigs,
} from "@/lib/api-config-store";
import { getIpUserIds } from "@/lib/assoc-store";
import {
  countPosts,
  countPostsCreatedSince,
  countWorks,
} from "@/lib/content-store";
import { isIpBanned } from "@/lib/ip-access-store";
import { getAccountPlanAssignment } from "@/lib/member-plan-store";
import { getModelHealthMap } from "@/lib/model-health";
import {
  getCostBreakdownByModel,
  getPaidQuota,
  getQuota,
  getSiteDailyStats,
  getUsageLog,
} from "@/lib/quota-store";
import { formatCodeForDisplay } from "@/lib/redemption-defs";
import {
  getRedemptionStats,
  listGlobalRecords,
  listRedemptionCodes,
} from "@/lib/redemption-store";
import { getUnlimitedUntil } from "@/lib/unlimited-store";
import {
  countUsers,
  countUsersCreatedSince,
  findUserByEmail,
  findUserById,
  findUsersByIds,
} from "@/lib/user-store";

export type AgentToolDefinition = {
  name: string;
  description: string;
  /** OpenAI 兼容的 JSON Schema 参数定义。 */
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
};

/* ------------------------------------------------------------------------ */
/* 输出整形辅助                                                              */
/* ------------------------------------------------------------------------ */

/** credit/成本类浮点数保留 4 位小数,避免长尾数字浪费上下文。 */
function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** ms epoch → ISO 字符串(模型可读性更好);空值统一返回 null。 */
function iso(ts: number | null | undefined): string | null {
  return typeof ts === "number" && Number.isFinite(ts) && ts > 0
    ? new Date(ts).toISOString()
    : null;
}

function clampInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/* ------------------------------------------------------------------------ */
/* 工具定义                                                                  */
/* ------------------------------------------------------------------------ */

const DAYS_PARAM = {
  type: "integer",
  minimum: 1,
  maximum: 30,
  description: "统计天数(含今天),默认 7",
} as const;

const LIMIT_PARAM = {
  type: "integer",
  minimum: 1,
  maximum: 50,
  description: "返回条数上限,默认 20",
} as const;

export const AGENT_TOOLS: AgentToolDefinition[] = [
  {
    name: "get_today_overview",
    description:
      "今日经营总览:调用量/Token/消耗(对比昨日环比)、毛利估算、缓存节省、状态码分布,以及封禁数、套餐分布、即将到期会员数。回答「今天怎么样」类问题必调。",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const [business, quick] = await Promise.all([
        getBusinessOverview(),
        getAdminQuickStats(),
      ]);
      return {
        today: {
          day: business.today.day,
          calls: business.today.calls,
          tokens: Math.round(business.today.tokens),
          costCredits: round(business.today.cost),
          cachedTokens: Math.round(business.today.cached),
          statusBreakdown: business.today.status,
        },
        yesterday: {
          calls: business.yesterday.calls,
          tokens: Math.round(business.yesterday.tokens),
          costCredits: round(business.yesterday.cost),
        },
        todayTokenSplit: {
          input: Math.round(business.todaySplit.inputTokens),
          output: Math.round(business.todaySplit.outputTokens),
          cached: Math.round(business.todaySplit.cachedTokens),
        },
        marginToday: business.margin
          ? {
              chargedCredits: round(business.margin.charged),
              upstreamCostEstimate: round(business.margin.upstreamCost),
              marginPct: round(business.margin.marginPct, 1),
            }
          : null,
        cacheSavingsTodayCredits: round(business.cacheSavingsToday),
        bannedUsers: quick.bannedUsers,
        bannedIps: quick.bannedIps,
        planDistribution: quick.planCounts,
        membershipsExpiringIn7Days: quick.expiringSoon,
      };
    },
  },
  {
    name: "get_site_usage_range",
    description:
      "全站最近 N 天(含今天)的每日用量趋势:调用数、Token、消耗 credit、缓存 token、状态码分布。",
    parameters: {
      type: "object",
      properties: { days: DAYS_PARAM },
      additionalProperties: false,
    },
    async execute(args) {
      const days = clampInt(args.days, 7, 1, 30);
      const stats = await getSiteDailyStats(days);
      return {
        days,
        daily: stats.map((day) => ({
          day: day.day,
          calls: day.calls,
          tokens: Math.round(day.tokens),
          costCredits: round(day.cost),
          cachedTokens: Math.round(day.cached),
          statusBreakdown: day.status,
        })),
      };
    },
  },
  {
    name: "get_model_usage",
    description:
      "最近 N 天按模型维度的消耗排行(credit 与 token),回答「哪些模型最烧钱/最常用」。",
    parameters: {
      type: "object",
      properties: { days: DAYS_PARAM },
      additionalProperties: false,
    },
    async execute(args) {
      const days = clampInt(args.days, 7, 1, 30);
      const models = await getModelConfigs();
      const labelById = new Map(models.map((m) => [m.id, m.label]));
      const breakdown = await getCostBreakdownByModel(
        models.map((m) => m.id),
        days,
      );
      return {
        days,
        ranking: breakdown.slice(0, 15).map((item) => ({
          model: item.id,
          label: labelById.get(item.id) ?? item.id,
          costCredits: round(item.cost),
          tokens: Math.round(item.tokens),
        })),
      };
    },
  },
  {
    name: "list_accounts",
    description:
      "账号列表:套餐、免费/付费额度、倍率、密钥/IP/设备数、近7日用量,按近7日消耗降序。可用 search 按邮箱/昵称模糊过滤。",
    parameters: {
      type: "object",
      properties: {
        search: { type: "string", description: "按邮箱或昵称模糊过滤(可选)" },
        limit: LIMIT_PARAM,
      },
      additionalProperties: false,
    },
    async execute(args) {
      const search = text(args.search).toLowerCase();
      const limit = clampInt(args.limit, 20, 1, 50);
      let rows = await getAccountsOverview();
      if (search) {
        rows = rows.filter(
          (row) =>
            row.email.toLowerCase().includes(search) ||
            row.displayName.toLowerCase().includes(search),
        );
      }
      return {
        total: rows.length,
        accounts: rows.slice(0, limit).map((row) => ({
          userId: row.userId,
          email: row.email,
          displayName: row.displayName,
          plan: row.planId,
          planDaysRemaining: row.planDaysRemaining,
          planExpired: row.planExpired,
          banned: row.banned,
          banReason: row.banReason || null,
          paid: row.paid,
          isAdmin: row.isAdmin,
          freeCredits: {
            remaining: round(row.remainingCredits),
            used: round(row.usedCredits),
            limit: round(row.limitCredits),
          },
          paidCredits: {
            remaining: round(row.paidRemaining),
            limit: round(row.paidLimit),
          },
          usageRate: row.usageRate,
          keys: row.keyCount,
          ips: row.ipCount,
          devices: row.deviceCount,
          last7d: {
            calls: row.calls7d,
            tokens: Math.round(row.tokens7d),
            costCredits: round(row.cost7d),
          },
          createdAt: row.createdAt,
        })),
      };
    },
  },
  {
    name: "get_account_detail",
    description:
      "单个账号详情(入参为邮箱或 userId):免费/付费额度与额度包明细、套餐与周期窗口用量、密钥明细、最近 IP/设备、最近调用、风险摘要、无限体验状态。",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "账号邮箱或 userId" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    async execute(args) {
      const query = text(args.query);
      if (!query) return { error: "缺少 query 参数" };
      const user = query.includes("@")
        ? await findUserByEmail(query)
        : await findUserById(query);
      if (!user) return { error: `未找到账号:${query}` };

      const [detail, quota, paidQuota, assignment, unlimitedUntil, usageLog] =
        await Promise.all([
          getAccountDetail(user.id),
          getQuota(user.id),
          getPaidQuota(user.id),
          getAccountPlanAssignment(user.id),
          getUnlimitedUntil(user.id),
          getUsageLog(user.id, 10),
        ]);
      if (!detail) return { error: "账号详情加载失败" };

      return {
        account: {
          userId: user.id,
          email: user.email,
          displayName: user.displayName,
          plan: detail.account.planId,
          banned: detail.account.banned,
          banReason: detail.account.banReason || null,
          usageRate: detail.account.usageRate,
          createdAt: user.createdAt,
        },
        freeQuota: {
          remaining: round(quota.remainingCredits),
          used: round(quota.usedCredits),
          baseLimit: round(quota.baseLimitCredits),
          grants: quota.grants.map((grant) => ({
            amount: round(grant.amount),
            remaining: round(grant.remaining),
            expiresAt: iso(grant.expiresAt),
            source: grant.source,
          })),
        },
        paidQuota: {
          remaining: round(paidQuota.paidRemainingCredits),
          used: round(paidQuota.paidUsedCredits),
          limit: round(paidQuota.paidLimitCredits),
        },
        plan: {
          id: assignment.planId,
          daysRemaining: assignment.daysRemaining,
          expired: assignment.expired,
          windows: detail.account.windows,
        },
        unlimitedUntil: iso(unlimitedUntil),
        keys: detail.keys,
        recentIps: detail.recentIps.slice(0, 5).map((row) => ({
          ip: row.ip,
          lastSeen: iso(row.lastSeen),
          calls: row.calls,
          accountCount: row.accountCount,
          geo: row.geo,
        })),
        devices: detail.devices.slice(0, 5).map((row) => ({
          fingerprint: row.fingerprint,
          accountCount: row.accountCount,
          flags: row.flags,
        })),
        recentCalls: usageLog.map((entry) => ({
          ts: iso(entry.ts),
          model: entry.model,
          totalTokens: entry.totalTokens,
          costCredits: round(entry.cost),
          status: entry.status ?? null,
          latencyMs: entry.latencyMs ?? null,
          error: entry.error ?? null,
          app: entry.app ?? null,
        })),
        risk: detail.risk,
      };
    },
  },
  {
    name: "get_recent_api_calls",
    description:
      "全站最近的 API 调用审计记录,可按模型名/HTTP状态码/密钥前缀过滤。含用户邮箱、IP、token、成本、延迟、错误信息。排障与追责用。",
    parameters: {
      type: "object",
      properties: {
        limit: LIMIT_PARAM,
        model: { type: "string", description: "按模型 id 过滤(可选)" },
        status: { type: "integer", description: "按上游 HTTP 状态码过滤,如 429/500(可选)" },
        keyPrefix: { type: "string", description: "按密钥前缀过滤(可选)" },
      },
      additionalProperties: false,
    },
    async execute(args) {
      const limit = clampInt(args.limit, 20, 1, 50);
      const model = text(args.model);
      const keyPrefix = text(args.keyPrefix);
      const statusRaw =
        typeof args.status === "number" && Number.isFinite(args.status)
          ? Math.floor(args.status)
          : 0;

      let calls = await getRecentApiCalls(300);
      if (model) {
        calls = calls.filter(
          (call) => call.model === model || call.model.includes(model),
        );
      }
      if (statusRaw > 0) {
        calls = calls.filter((call) => call.status === statusRaw);
      }
      if (keyPrefix) {
        calls = calls.filter((call) => call.keyPrefix === keyPrefix);
      }
      calls = calls.slice(0, limit);

      const users = await findUsersByIds([
        ...new Set(calls.map((call) => call.userId)),
      ]);
      return calls.map((call) => ({
        ts: iso(call.ts),
        user: users.get(call.userId)?.email ?? call.userId,
        keyPrefix: call.keyPrefix,
        ip: call.ip,
        model: call.model,
        endpoint: call.endpoint,
        totalTokens: call.totalTokens,
        costCredits: round(call.cost),
        status: call.status ?? null,
        latencyMs: call.latencyMs ?? null,
        error: call.error ?? null,
        app: call.app ?? null,
      }));
    },
  },
  {
    name: "get_model_catalog",
    description:
      "模型目录:id、名称、上下文窗口、平台售价(USD/1M token)、计费方式、启用状态、别名。",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const models = await getModelConfigs();
      return models.map((model) => ({
        id: model.id,
        label: model.label,
        provider: model.provider,
        contextWindow: model.contextWindow,
        enabled: model.enabled,
        billing: model.billing,
        inputPrice: model.inputPrice ?? null,
        outputPrice: model.outputPrice ?? null,
        cachePrice: model.cachePrice ?? null,
        requestPrice: model.requestPrice ?? null,
        aliases: model.aliases ?? [],
      }));
    },
  },
  {
    name: "get_model_health",
    description:
      "各启用模型的实时健康状态(up/degraded/down)、延迟、吞吐、最近探测时间。",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const models = await getEnabledModelConfigs();
      const health = await getModelHealthMap(models.map((m) => m.id));
      return models.map((model) => ({
        id: model.id,
        label: model.label,
        status: health[model.id]?.status ?? "unknown",
        latencyMs: health[model.id]?.latencyMs ?? null,
        throughputTps: health[model.id]?.throughputTps ?? null,
        checkedAt: iso(health[model.id]?.checkedAt),
      }));
    },
  },
  {
    name: "list_redeem_codes",
    description:
      "兑换码列表(类型/额度/状态/已兑次数/有效期/备注)与整体统计(总码数、生效中、已兑换、未消耗额度)。",
    parameters: {
      type: "object",
      properties: { limit: LIMIT_PARAM },
      additionalProperties: false,
    },
    async execute(args) {
      const limit = clampInt(args.limit, 20, 1, 50);
      const [codes, stats] = await Promise.all([
        listRedemptionCodes(),
        getRedemptionStats(),
      ]);
      return {
        stats,
        codes: codes.slice(0, limit).map((code) => ({
          code: formatCodeForDisplay(code.code),
          kind: code.kind,
          credits: code.credits ?? null,
          creditCategory: code.creditCategory ?? "free",
          planId: code.planId ?? null,
          planDays: code.planDays ?? null,
          unlimitedSeconds: code.unlimitedSeconds ?? null,
          status: code.status,
          expired: code.expired,
          redeemedCount: code.redeemedCount,
          maxRedemptions: code.maxRedemptions,
          expiresAt: iso(code.expiresAt),
          note: code.note,
          createdAt: iso(code.createdAt),
        })),
      };
    },
  },
  {
    name: "get_redemption_records",
    description:
      "最近的兑换记录:谁、什么时候、兑了哪个码、得到什么(额度/会员/无限体验)、记录状态。",
    parameters: {
      type: "object",
      properties: { limit: LIMIT_PARAM },
      additionalProperties: false,
    },
    async execute(args) {
      const limit = clampInt(args.limit, 20, 1, 50);
      const records = await listGlobalRecords(limit);
      return records.map((record) => ({
        user: record.userEmail,
        code: formatCodeForDisplay(record.code),
        kind: record.kind,
        credits: record.credits ?? null,
        creditCategory: record.creditCategory ?? "free",
        planId: record.planId ?? null,
        planDays: record.planDays ?? null,
        unlimitedUntil: iso(record.unlimitedUntil),
        redeemedAt: iso(record.redeemedAt),
        status: record.status,
        ip: record.ip,
      }));
    },
  },
  {
    name: "get_analytics_overview",
    description:
      "站点访问分析:总浏览量、近24h/7天浏览、热门页面、地域(国家/城市)分布、近14天每日趋势。",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const overview = await getAnalyticsOverview({ recentLimit: 5 });
      return {
        totalPageViews: overview.totalPageViews,
        uniqueVisitorsApprox: overview.uniqueVisitorsApprox,
        pageViewsLast24Hours: overview.pageViewsLast24Hours,
        pageViewsLast7Days: overview.pageViewsLast7Days,
        topPaths: overview.topPaths.slice(0, 10),
        topCountries: overview.topCountries.slice(0, 10),
        topCities: overview.topCities.slice(0, 10),
        dailyPageViews: overview.dailyPageViews.slice(-14),
      };
    },
  },
  {
    name: "get_ip_associations",
    description:
      "查询某个 IP 上出现过哪些账号(多开/团伙排查),以及该 IP 是否已被封禁。",
    parameters: {
      type: "object",
      properties: { ip: { type: "string", description: "要查询的 IP 地址" } },
      required: ["ip"],
      additionalProperties: false,
    },
    async execute(args) {
      const ip = text(args.ip);
      if (!ip) return { error: "缺少 ip 参数" };
      const [userIds, banned] = await Promise.all([
        getIpUserIds(ip),
        isIpBanned(ip),
      ]);
      const users = await findUsersByIds(userIds);
      return {
        ip,
        banned,
        accountCount: userIds.length,
        accounts: userIds.slice(0, 20).map((id) => {
          const user = users.get(id);
          return {
            userId: id,
            email: user?.email ?? "",
            displayName: user?.displayName ?? "(未知账号)",
            banned: Boolean(user?.banned),
          };
        }),
      };
    },
  },
  {
    name: "get_community_stats",
    description:
      "社区内容统计:用户总数、近7日新增用户、帖子/作品总量与近7日新增。",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000);
      const [totalUsers, newUsers, totalPosts, newPosts, totalWorks] =
        await Promise.all([
          countUsers(),
          countUsersCreatedSince(sevenDaysAgo),
          countPosts(),
          countPostsCreatedSince(sevenDaysAgo),
          countWorks(),
        ]);
      return {
        totalUsers,
        newUsersLast7Days: newUsers,
        totalPosts,
        newPostsLast7Days: newPosts,
        totalWorks,
      };
    },
  },
  {
    name: "get_api_usage_audit",
    description:
      "API 累计审计总账(全周期,非每日):总调用/总token/总成本,以及按密钥、按IP、按模型的累计排行。",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const audit = await getApiUsageAudit();
      return {
        totals: {
          calls: audit.totals.calls,
          totalTokens: Math.round(audit.totals.totalTokens),
          costCredits: round(audit.totals.cost),
        },
        topKeys: audit.keys.slice(0, 10).map((row) => ({
          keyPrefix: row.keyPrefix,
          owner: row.email || row.displayName || row.userId,
          calls: row.count,
          totalTokens: Math.round(row.totalTokens),
          costCredits: round(row.cost),
          lastAt: iso(row.lastAt),
          lastIp: row.lastIp,
        })),
        topIps: audit.ips.slice(0, 10).map((row) => ({
          ip: row.ip,
          calls: row.count,
          totalTokens: Math.round(row.totalTokens),
          costCredits: round(row.cost),
          lastAt: iso(row.lastAt),
        })),
        topModels: audit.models.slice(0, 10).map((row) => ({
          model: row.model,
          calls: row.count,
          totalTokens: Math.round(row.totalTokens),
          costCredits: round(row.cost),
        })),
      };
    },
  },
];

/* ------------------------------------------------------------------------ */
/* 供 Agent 循环调用的入口                                                   */
/* ------------------------------------------------------------------------ */

const TOOL_BY_NAME = new Map(AGENT_TOOLS.map((tool) => [tool.name, tool]));

/** OpenAI 兼容的 tools 参数。 */
export function toolSchemasForUpstream(): Record<string, unknown>[] {
  return AGENT_TOOLS.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

export type AgentToolResult = { ok: true; data: unknown } | { ok: false; error: string };

/** 执行一个只读工具;任何异常都收敛为错误对象,不让循环中断。 */
export async function executeAgentTool(
  name: string,
  args: Record<string, unknown>,
): Promise<AgentToolResult> {
  const tool = TOOL_BY_NAME.get(name);
  if (!tool) return { ok: false, error: `未知工具:${name}` };
  try {
    return { ok: true, data: await tool.execute(args) };
  } catch (error) {
    console.error(`[agent] tool ${name} failed`, error);
    return {
      ok: false,
      error: `工具执行失败:${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
