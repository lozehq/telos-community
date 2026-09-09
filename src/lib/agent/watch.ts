/**
 * 后台 AI 助手的自动监控引擎(仅服务端)。
 *
 * 每小时由 /api/cron/agent-watch 触发:
 * 1. 读取管理员配置的规则(Redis config:agentWatch,悬浮窗设置面板可改);
 * 2. 复用现有 store 聚合函数评估:每日消耗阈值 / 错误率 / 模型宕机 / 大额账号;
 * 3. 命中且当日未发过的 → 由 LLM 写一段中文摘要(失败降级为固定模板)
 *    → 通过 SMTP 发给管理员;同规则每天最多一封,防止轰炸;
 * 4. 每次运行结果写入 agent:watch:last,悬浮窗设置面板展示。
 */

import {
  getBusinessOverview,
} from "@/lib/admin";
import {
  getEnabledModelConfigs,
  getUpstreamConfig,
} from "@/lib/api-config-store";
import { isEmailConfigured, sendAdminWatchEmail } from "@/lib/email";
import { getModelHealthMap } from "@/lib/model-health";
import {
  getCostBreakdownByUser,
  getSiteDailyStats,
} from "@/lib/quota-store";
import { getRedis } from "@/lib/redis";
import { withUpstreamDispatcher } from "@/lib/upstream-dispatcher";
import { listUsersForAdmin } from "@/lib/user-store";
import {
  DEFAULT_WATCH_CONFIG,
  type WatchConfig,
  type WatchFinding,
  type WatchLastRun,
} from "@/lib/agent/watch-config";

const CONFIG_KEY = "config:agentWatch";
const LAST_RUN_KEY = "agent:watch:last";
/** 发送去重标记的过期时间:2 天(跨时区日界也够用)。 */
const SENT_MARKER_TTL_SECONDS = 172800;
/** 错误率规则的最小样本量,避免低调用量的误报。 */
const ERROR_RATE_MIN_CALLS = 20;

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 北京时间的 yyyymmdd(邮件去重按天)。 */
function beijingDayKey(ts: number): string {
  return new Date(ts)
    .toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" })
    .replaceAll("-", "");
}

/* ------------------------------------------------------------------------ */
/* 配置读写                                                                  */
/* ------------------------------------------------------------------------ */

export async function getWatchConfig(): Promise<WatchConfig> {
  const stored = await getRedis().get<WatchConfig>(CONFIG_KEY);
  return stored ? { ...DEFAULT_WATCH_CONFIG, ...stored } : DEFAULT_WATCH_CONFIG;
}

export async function setWatchConfig(
  config: WatchConfig,
): Promise<WatchConfig> {
  await getRedis().set(CONFIG_KEY, config);
  return config;
}

export async function getWatchLastRun(): Promise<WatchLastRun | null> {
  return (await getRedis().get<WatchLastRun>(LAST_RUN_KEY)) ?? null;
}

/* ------------------------------------------------------------------------ */
/* 规则评估                                                                  */
/* ------------------------------------------------------------------------ */

export async function evaluateWatch(
  config: WatchConfig,
): Promise<WatchFinding[]> {
  const findings: WatchFinding[] = [];
  const models = await getEnabledModelConfigs();

  const [business, health, daily] = await Promise.all([
    getBusinessOverview(),
    getModelHealthMap(models.map((model) => model.id)),
    getSiteDailyStats(1),
  ]);

  // 规则 1:今日全站消耗超过阈值。
  if (
    config.dailyCostThreshold > 0 &&
    business.today.cost > config.dailyCostThreshold
  ) {
    findings.push({
      rule: "daily_cost",
      severity: "warn",
      title: "今日全站消耗超过阈值",
      detail: `今日已消耗 ${round(business.today.cost)} credits(阈值 ${
        config.dailyCostThreshold
      }),共 ${business.today.calls} 次调用;昨日全天 ${round(
        business.yesterday.cost,
      )} credits。`,
    });
  }

  // 规则 2:今日错误率超过阈值(auth/quota/upstream/other 占比)。
  if (config.errorRatePctThreshold > 0) {
    const today = daily[0];
    const calls = today?.calls ?? 0;
    if (calls >= ERROR_RATE_MIN_CALLS) {
      const errors = calls - (today.status.ok ?? 0);
      const pct = (errors / calls) * 100;
      if (pct >= config.errorRatePctThreshold) {
        findings.push({
          rule: "error_rate",
          severity: "warn",
          title: "今日 API 错误率超过阈值",
          detail: `今日 ${calls} 次调用中 ${errors} 次失败(${pct.toFixed(
            1,
          )}%,阈值 ${config.errorRatePctThreshold}%):auth ${
            today.status.auth ?? 0
          } / quota ${today.status.quota ?? 0} / upstream ${
            today.status.upstream ?? 0
          } / other ${today.status.other ?? 0}。`,
        });
      }
    }
  }

  // 规则 3:模型宕机/降级通知(数据来自 model-health cron 的探测结果)。
  if (config.modelDownNotify) {
    for (const model of models) {
      const status = health[model.id]?.status;
      if (status === "down") {
        findings.push({
          rule: "model_down",
          severity: "critical",
          title: `模型不可用:${model.label}`,
          detail: `健康探测显示 down(延迟 ${
            health[model.id]?.latencyMs ?? "—"
          }ms)。该模型的调用将持续失败,建议到「API 中心」检查或暂时下线。`,
        });
      } else if (status === "degraded") {
        findings.push({
          rule: "model_down",
          severity: "warn",
          title: `模型降级:${model.label}`,
          detail: `健康探测显示 degraded(延迟 ${
            health[model.id]?.latencyMs ?? "—"
          }ms),响应偏慢。`,
        });
      }
    }
  }

  // 规则 4:单账号今日消耗超过阈值(取最烧钱的前 3 个)。
  if (config.bigSpenderThreshold > 0) {
    const users = await listUsersForAdmin();
    const breakdown = await getCostBreakdownByUser(
      users.map((user) => user.id),
      1,
    );
    const hits = breakdown
      .filter((row) => row.cost >= config.bigSpenderThreshold)
      .slice(0, 3);
    for (const hit of hits) {
      const user = users.find((item) => item.id === hit.id);
      findings.push({
        rule: "big_spender",
        severity: "info",
        title: `账号今日消耗较大:${user?.displayName ?? hit.id}`,
        detail: `今日消耗 ${round(hit.cost)} credits(阈值 ${
          config.bigSpenderThreshold
        }),邮箱 ${user?.email ?? "—"}。可到「账号中心」查看其用量与调用明细。`,
      });
    }
  }

  return findings;
}

/* ------------------------------------------------------------------------ */
/* 邮件正文(LLM 撰写,失败降级)                                             */
/* ------------------------------------------------------------------------ */

function fallbackDigest(findings: WatchFinding[]): string {
  return [
    "监控发现以下情况:",
    ...findings.map(
      (finding) => `- [${finding.severity}] ${finding.title}:${finding.detail}`,
    ),
    "",
    "请登录后台查看详情。",
  ].join("\n");
}

/** 用默认模型(上下文最大)非流式生成一段中文邮件摘要;任何失败都降级为模板。 */
async function composeDigest(findings: WatchFinding[]): Promise<string> {
  const fallback = fallbackDigest(findings);
  try {
    const [upstream, models] = await Promise.all([
      getUpstreamConfig(),
      getEnabledModelConfigs(),
    ]);
    const model = models.reduce<(typeof models)[number] | null>(
      (best, item) =>
        best && best.contextWindow >= item.contextWindow ? best : item,
      null,
    );
    if (!upstream.baseUrl || !upstream.apiKey || !model) return fallback;

    const response = await fetch(
      `${upstream.baseUrl}/v1/chat/completions`,
      withUpstreamDispatcher({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${upstream.apiKey}`,
        },
        body: JSON.stringify({
          model: model.id,
          max_tokens: 600,
          messages: [
            {
              role: "system",
              content:
                "你是 Telos 社区的运营监控助手。把给管理员的监控结果整理成一段简洁的中文邮件正文(120-220 字):先一句话概述,再列要点,最后给一条建议动作。直接输出正文,不要主题行,不要寒暄。",
            },
            {
              role: "user",
              content: JSON.stringify({
                at: new Date().toISOString(),
                findings,
              }),
            },
          ],
        }),
      }),
    );
    if (!response.ok) return fallback;
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || fallback;
  } catch (error) {
    console.error("[agent-watch] digest compose failed, using fallback", error);
    return fallback;
  }
}

function resolveRecipients(config: WatchConfig): string[] {
  if (config.recipients.length > 0) return config.recipients;
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------------ */
/* 主入口(cron 调用)                                                        */
/* ------------------------------------------------------------------------ */

export async function runWatchAndNotify(): Promise<WatchLastRun> {
  const redis = getRedis();
  const config = await getWatchConfig();
  const now = Date.now();

  if (!config.enabled) {
    const last: WatchLastRun = {
      ranAt: now,
      enabled: false,
      findings: [],
      emailedTo: [],
      note: "监控未开启",
    };
    await redis.set(LAST_RUN_KEY, last);
    return last;
  }

  const findings = await evaluateWatch(config);

  if (findings.length === 0) {
    const last: WatchLastRun = {
      ranAt: now,
      enabled: true,
      findings: [],
      emailedTo: [],
    };
    await redis.set(LAST_RUN_KEY, last);
    return last;
  }

  // 当日按规则去重:同一条规则每天只发一封。
  const day = beijingDayKey(now);
  const pending: WatchFinding[] = [];
  for (const finding of findings) {
    const sentKey = `agent:watch:sent:${day}:${finding.rule}`;
    if (!(await redis.get(sentKey))) {
      pending.push(finding);
    }
  }

  if (pending.length === 0) {
    const last: WatchLastRun = {
      ranAt: now,
      enabled: true,
      findings,
      emailedTo: [],
      note: "命中规则,但今日已发过提醒,不再重复发送",
    };
    await redis.set(LAST_RUN_KEY, last);
    return last;
  }

  const digest = await composeDigest(pending);
  const recipients = resolveRecipients(config);
  const emailedTo: string[] = [];
  let note: string | undefined;

  if (!isEmailConfigured()) {
    note = "SMTP 未配置,邮件未发送(请在服务端配置 SMTP_HOST/USER/PASS)";
  } else if (recipients.length === 0) {
    note = "未配置收件人(recipients 为空且 ADMIN_EMAILS 未设置)";
  } else {
    for (const to of recipients) {
      try {
        await sendAdminWatchEmail(to, {
          findings: pending,
          digestText: digest,
          at: now,
        });
        emailedTo.push(to);
      } catch (error) {
        console.error("[agent-watch] email failed", to, error);
      }
    }
    if (emailedTo.length === 0) {
      note = "邮件发送失败,请检查 SMTP 配置";
    }
  }

  // 标记当日已发送(无论 SMTP 成败都标记:失败的邮件当天不再重试轰炸)。
  for (const rule of new Set(pending.map((finding) => finding.rule))) {
    await redis.set(`agent:watch:sent:${day}:${rule}`, true, {
      ex: SENT_MARKER_TTL_SECONDS,
    });
  }

  const last: WatchLastRun = {
    ranAt: now,
    enabled: true,
    findings,
    emailedTo,
    note,
  };
  await redis.set(LAST_RUN_KEY, last);
  return last;
}
