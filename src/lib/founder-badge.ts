/**
 * Client-safe founder badge helpers (no Node/fs).
 * Founder rank is 1-based by registration order among early members.
 */

export function formatFounderBadgeTitle(founderRank: number): string {
  const safeRank = Math.max(1, Math.floor(founderRank) || 1);
  return `No.${safeRank} Founder`;
}
