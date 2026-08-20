/**
 * Membership plan catalog — pure data + types, NO server-only imports.
 *
 * This module is safe to import from client components (badges, plan pickers).
 * The Redis-backed read/write logic lives in `member-plan-store.ts`, which
 * re-exports these definitions so server code has a single import site.
 *
 * Coding-plan naming follows the industry norm (Claude Code / Cursor): plain
 * tier names — Free / Pro / Max / Ultra — not "会员".
 */

export type MemberPlanId = "free" | "charity" | "standard" | "premium";

export type MemberPlan = {
  id: MemberPlanId;
  /** 英文档位名(标签上显示) */
  label: string;
  /** 中文副标 */
  labelZh: string;
  badgeText: string;
  /** Tailwind classes for the badge (theme-aware). */
  badgeClass: string;
  /** Periodic credit limits (credits). undefined/0 = unlimited. */
  h5?: number;
  week?: number;
  month?: number;
  description: string;
  /** 特权说明(展示用) */
  perks: string[];
};

export const MEMBER_PLANS: readonly MemberPlan[] = [
  {
    id: "free",
    label: "Free",
    labelZh: "免费版",
    badgeText: "Free",
    badgeClass: "bg-secondary text-secondary-foreground border border-border",
    // 免费档不提供任何 API 额度(2026-08-20 起):窗口存在但为 0,
    // 任何调用都被拦截。注意:不能删掉这个键 —— 无窗口在该系统里等于无限。
    month: 0,
    description: "社区访问,API 额度需兑换码或升级套餐",
    perks: ["社区访问"],
  },
  {
    id: "charity",
    label: "Pro",
    labelZh: "公益版",
    badgeText: "Pro",
    badgeClass: "bg-success/15 text-success border border-success/30",
    week: 20,
    month: 60,
    description: "Coding Plan 公益档,每周 20 / 每月 60 额度",
    perks: ["每周 20 额度", "每月 60 额度", "公益标识"],
  },
  {
    id: "standard",
    label: "Max",
    labelZh: "标准版",
    badgeText: "Max",
    badgeClass: "bg-info/15 text-info border border-info/30",
    h5: 10,
    week: 50,
    month: 150,
    description: "Coding Plan 主力档,5h 10 / 每周 50 / 每月 150 额度",
    perks: ["5小时 10 额度", "每周 50 额度", "每月 150 额度"],
  },
  {
    id: "premium",
    label: "Ultra",
    labelZh: "旗舰版",
    badgeText: "Ultra",
    badgeClass: "bg-warning/15 text-warning border border-warning/30",
    h5: 40,
    week: 200,
    month: 600,
    description: "Coding Plan 旗舰档,5h 40 / 每周 200 / 每月 600 额度",
    perks: ["5小时 40 额度", "每周 200 额度", "每月 600 额度", "优先支持"],
  },
] as const;

export function getMemberPlanDef(planId: string): MemberPlan {
  return MEMBER_PLANS.find((plan) => plan.id === planId) ?? MEMBER_PLANS[0];
}
