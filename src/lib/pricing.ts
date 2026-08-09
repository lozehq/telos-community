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

/**
 * Conservative upper-bound token estimate for the request body, used to
 * pre-authorize (hold) credits BEFORE forwarding upstream. It only needs to be
 * a reasonable worst case — the real cost is reconciled after the response.
 */
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;
const CHARS_PER_TOKEN_ESTIMATE = 4;

function estimateInputTokens(body: Record<string, unknown>): number {
  try {
    const billedParts: unknown[] = [];
    if (Array.isArray(body.messages)) billedParts.push(body.messages);
    if (body.system) billedParts.push(body.system);
    if (typeof body.prompt === "string") billedParts.push(body.prompt);
    if (billedParts.length === 0) return 0;
    const serializedLength = JSON.stringify(billedParts).length;
    return Math.ceil(serializedLength / CHARS_PER_TOKEN_ESTIMATE);
  } catch {
    return 0;
  }
}

function estimateMaxOutputTokens(
  body: Record<string, unknown>,
  model: ModelConfig,
): number {
  const requestedMax =
    body.max_tokens ?? body.max_completion_tokens ?? body.max_output_tokens;
  const parsedMax =
    typeof requestedMax === "number" &&
    Number.isFinite(requestedMax) &&
    requestedMax > 0
      ? requestedMax
      : DEFAULT_MAX_OUTPUT_TOKENS;
  return model.contextWindow > 0
    ? Math.min(parsedMax, model.contextWindow)
    : parsedMax;
}

/**
 * Estimate the maximum credit cost of a request so it can be held up-front.
 * For request-billed models this is simply the flat per-call price.
 */
export function estimateMaxCost(
  model: ModelConfig,
  body: Record<string, unknown>,
): number {
  if (model.billing === "request") {
    return Math.max(0, model.requestPrice ?? 0);
  }

  const inputTokens = estimateInputTokens(body);
  const outputTokens = estimateMaxOutputTokens(body, model);
  const cost = computeCost(model, { inputTokens, outputTokens });
  return Number.isFinite(cost) && cost > 0 ? cost : 0;
}
