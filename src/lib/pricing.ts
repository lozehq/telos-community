import type { ModelConfig } from "@/data/api-models";

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
};

/**
 * Compute the credit cost of a single request given the model config and usage.
 *
 * - billing "request": flat `requestPrice` per call.
 * - billing "token": input/output/cache priced per 1M tokens.
 *
 * 1 credit == 1 USD of upstream cost (prices are USD / 1M tokens).
 */
export function computeCost(model: ModelConfig, usage: TokenUsage): number {
  if (model.billing === "request") {
    return Math.max(0, model.requestPrice ?? 0);
  }

  const perMillion = 1_000_000;
  const inputCost =
    ((usage.inputTokens || 0) / perMillion) * (model.inputPrice ?? 0);
  const outputCost =
    ((usage.outputTokens || 0) / perMillion) * (model.outputPrice ?? 0);
  const cacheCost =
    ((usage.cachedTokens || 0) / perMillion) * (model.cachePrice ?? 0);

  const total = inputCost + outputCost + cacheCost;
  // Guard against negative/NaN and keep a sane precision.
  return Number.isFinite(total) ? Math.max(0, total) : 0;
}

/**
 * Format a USD-per-1M-tokens price for display, e.g. 2.5 -> "$2.5", 0 -> "$0".
 */
export function formatPrice(price: number | undefined): string {
  if (!price || price <= 0) return "$0";
  // Trim trailing zeros but keep up to 2 decimals.
  const rounded = Math.round(price * 100) / 100;
  return `$${rounded}`;
}

/**
 * Format a credit amount (USD-equivalent) for display with sensible precision.
 */
export function formatCredits(credits: number): string {
  if (!Number.isFinite(credits)) return "0";
  if (credits >= 1) return credits.toFixed(2);
  if (credits >= 0.01) return credits.toFixed(3);
  return credits.toFixed(5);
}
