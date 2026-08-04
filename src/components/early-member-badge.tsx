"use client";

import { AwardBadge } from "@/components/ui/award-badge";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";
import { cn } from "@/lib/utils";

type EarlyMemberBadgeProps = {
  className?: string;
  /** 顶栏用 xs，个人中心 / 首页用 sm 或 md */
  size?: "xs" | "sm" | "md";
  /**
   * 1-based founder rank among early members (by registration order).
   * Displays as English: "No.1 Founder", "No.2 Founder", ...
   */
  founderRank: number;
};

/**
 * Founder badge: AwardBadge with English "No.N Founder" ranking.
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
