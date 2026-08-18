import { getRedis } from "@/lib/redis";

/**
 * Per-account / per-key usage rate multiplier ("使用倍率").
 *
 * Lets an admin make a specific account or API key consume credits faster or
 * slower than the listed price (e.g. ×2 to burn faster, ×0.5 for a discount).
 * A key-level rate overrides the account-level rate; default is 1.
 *
 * Redis layout:
 *   rate:account:<userId>   -> number (multiplier)
 *   rate:key:<keyId>        -> number (multiplier)
 */

const ACCOUNT_RATE_KEY = (userId: string) => `rate:account:${userId}`;
const KEY_RATE_KEY = (keyId: string) => `rate:key:${keyId}`;

const MIN_RATE = 0.1;
const MAX_RATE = 100;
const DEFAULT_RATE = 1;

function normalizeRate(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, parsed));
}

export async function getAccountRate(userId: string): Promise<number> {
  const redis = getRedis();
  const raw = await redis.get<number>(ACCOUNT_RATE_KEY(userId));
  return normalizeRate(raw) ?? DEFAULT_RATE;
}

export async function getKeyRate(keyId: string): Promise<number | null> {
  const redis = getRedis();
  const raw = await redis.get<number>(KEY_RATE_KEY(keyId));
  return normalizeRate(raw);
}

/**
 * Effective rate for a call: the key's own rate if set, else the account's.
 * Returns 1 when neither is set.
 */
export async function getEffectiveRate(options: {
  userId: string;
  keyId?: string;
}): Promise<number> {
  if (options.keyId) {
    const keyRate = await getKeyRate(options.keyId);
    if (keyRate !== null) return keyRate;
  }
  return getAccountRate(options.userId);
}

export async function setAccountRate(
  userId: string,
  rate: number,
): Promise<number> {
  const redis = getRedis();
  const normalized = normalizeRate(rate);
  if (normalized === null || normalized === DEFAULT_RATE) {
    // Storing the default is noise; remove the key so reads fall back to 1.
    await redis.del(ACCOUNT_RATE_KEY(userId));
    return DEFAULT_RATE;
  }
  await redis.set(ACCOUNT_RATE_KEY(userId), normalized);
  return normalized;
}

export async function setKeyRate(
  keyId: string,
  rate: number | null,
): Promise<number | null> {
  const redis = getRedis();
  if (rate === null) {
    await redis.del(KEY_RATE_KEY(keyId));
    return null;
  }
  const normalized = normalizeRate(rate);
  if (normalized === null) {
    await redis.del(KEY_RATE_KEY(keyId));
    return null;
  }
  await redis.set(KEY_RATE_KEY(keyId), normalized);
  return normalized;
}
