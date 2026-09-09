/**
 * 后台 AI 助手监控配置的共享数据结构(纯类型 + zod schema,无服务端依赖,
 * 前后端共用)。读写逻辑在 src/lib/agent/watch.ts(仅服务端)。
 */

import { z } from "zod";

export const watchConfigSchema = z.object({
  /** 总开关。 */
  enabled: z.boolean(),
  /** 今日全站消耗超过(credits);0 = 不监控。 */
  dailyCostThreshold: z.number().min(0).max(1_000_000),
  /** 今日错误率(auth/quota/upstream/other 占比)超过百分比;0 = 不监控。 */
  errorRatePctThreshold: z.number().min(0).max(100),
  /** 模型宕机/降级通知。 */
  modelDownNotify: z.boolean(),
  /** 单账号今日消耗超过(credits);0 = 不监控。 */
  bigSpenderThreshold: z.number().min(0).max(1_000_000),
  /** 收件邮箱;空数组 = 使用 ADMIN_EMAILS。 */
  recipients: z.array(z.email()).max(20),
});

export type WatchConfig = z.infer<typeof watchConfigSchema>;

export const DEFAULT_WATCH_CONFIG: WatchConfig = {
  enabled: false,
  dailyCostThreshold: 0,
  errorRatePctThreshold: 0,
  modelDownNotify: false,
  bigSpenderThreshold: 0,
  recipients: [],
};

export type WatchRule = "daily_cost" | "error_rate" | "model_down" | "big_spender";

export type WatchFinding = {
  rule: WatchRule;
  severity: "info" | "warn" | "critical";
  title: string;
  detail: string;
};

/** 最近一次监控检查的结果,悬浮窗设置面板展示用。 */
export type WatchLastRun = {
  /** ms epoch。 */
  ranAt: number;
  enabled: boolean;
  findings: WatchFinding[];
  emailedTo: string[];
  note?: string;
};
