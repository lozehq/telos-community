"use client";

import React from "react";
import type { MemberPlanId } from "@/lib/member-plan-defs";
import { getMemberPlanDef } from "@/lib/member-plan-defs";
import { cn } from "@/lib/utils";

type BadgeSize = "xs" | "sm" | "md";

/**
 * Minimal tier label, modeled on how Claude Code / Cursor render plan tags:
 * a clean pill with the tier name and a restrained accent — no heavy badge
 * chrome. The premium feel lives in the plan cards, not the label.
 */
const TIER_STYLE: Record<
  MemberPlanId,
  { text: string; bg: string; ring: string }
> = {
  free: {
    text: "#71717a",
    bg: "rgba(113,113,122,0.08)",
    ring: "rgba(113,113,122,0.22)",
  },
  charity: {
    text: "#059669",
    bg: "rgba(16,185,129,0.1)",
    ring: "rgba(16,185,129,0.28)",
  },
  standard: {
    text: "#2563eb",
    bg: "rgba(59,130,246,0.1)",
    ring: "rgba(59,130,246,0.28)",
  },
  premium: {
    text: "#b45309",
    bg: "rgba(245,158,11,0.12)",
    ring: "rgba(245,158,11,0.32)",
  },
};

const sizeStyles: Record<BadgeSize, { padding: string; fontSize: string }> = {
  xs: { padding: "1px 7px", fontSize: "10px" },
  sm: { padding: "2px 9px", fontSize: "11px" },
  md: { padding: "3px 11px", fontSize: "12px" },
};

/**
 * Coding-plan tier label (Free / Pro / Max / Ultra). Minimal pill — clean
 * text, subtle tinted background, thin ring. Deliberately understated.
 */
export function MemberPlanBadge({
  planId,
  size = "sm",
  className,
}: {
  planId: MemberPlanId | string;
  size?: BadgeSize;
  className?: string;
}) {
  const plan = getMemberPlanDef(planId);
  const style = TIER_STYLE[plan.id] ?? TIER_STYLE.free;
  const sizing = sizeStyles[size];

  return (
    <span
      className={cn(
        "inline-flex select-none items-center rounded-full font-semibold tracking-wide",
        className,
      )}
      style={{
        background: style.bg,
        boxShadow: `0 0 0 1px ${style.ring} inset`,
        padding: sizing.padding,
        fontSize: sizing.fontSize,
        color: style.text,
      }}
      role="img"
      aria-label={`TELOS ${plan.label}`}
      title={`TELOS ${plan.label}(${plan.labelZh})`}
    >
      {plan.label}
    </span>
  );
}
