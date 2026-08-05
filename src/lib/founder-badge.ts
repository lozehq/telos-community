/**
 * Client-safe founder badge helpers (no Node/fs).
 * Rank is 1-based by registration order among early members.
 */

export function formatFounderBadgeTitle(founderRank: number): string {
  const safeRank = Math.max(1, Math.floor(founderRank) || 1);
  return `第 ${safeRank} 位创始成员`;
}
