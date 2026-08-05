"use client";

import { AwardBadge } from "@/components/ui/award-badge";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";
import { cn } from "@/lib/utils";

type EarlyMemberBadgeProps = {
  className?: string;
  /** 顶栏用 xs，个人中心 / 首页用 sm 或 md */
  size?: "xs" | "sm" | "md";
  /**
   * 1-based rank among early members (by registration order).
   * Displays as Chinese: "第 1 位创始成员", "第 2 位创始成员", ...
   */
  founderRank: number;
};

/**
 * 创始成员徽章：展示「第 N 位创始成员」
 */
export function EarlyMemberBadge({
  className,
  size = "sm",
  founderRank,
}: EarlyMemberBadgeProps) {
  const safeRank = Math.max(1, Math.floor(founderRank) || 1);
  const titleLabel = formatFounderBadgeTitle(safeRank);

  return (
    <AwardBadge
      type="golden-kitty"
      place={Math.min(safeRank, 3)}
      brandLabel="TELOS"
      titleLabel={titleLabel}
      size={size}
      className={cn("inline-block align-middle", className)}
    />
  );
}
