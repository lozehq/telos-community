import { getRedis } from "@/lib/redis";

/**
 * Fixed-window rate limiter backed by the shared Redis layer.
 *
 * Counting is atomic: each hit does a single INCR (returning the post-increment
 * value), so concurrent requests get distinct increasing counts — no lost
 * updates and no overshoot beyond the configured limit. The window's start
 * timestamp is encoded in the key; a TTL is attached on the first hit so old
 * buckets self-expire. On any Redis error we FAIL OPEN so a store outage never
 * locks real users out.
 *
 * IMPORTANT: this is only effective with a SHARED durable backend (REDIS_URL or
 * Upstash). With the in-memory fallback, counts are per-process and do not hold
 * across serverless instances — set a real Redis in production.
 */

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
};

type WindowSpec = {
  scope: string;
  identifier: string;
  windowSeconds: number;
};

/**
 * Derive the current window's counter key and the seconds until it resets.
 * Buckets are aligned to fixed windows (floor(now / window) * window).
 */
function resolveWindow(spec: WindowSpec): {
  counterKey: string;
  retryAfterSeconds: number;
} {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const windowStartSeconds =
    Math.floor(nowSeconds / spec.windowSeconds) * spec.windowSeconds;
  const windowResetSeconds = windowStartSeconds + spec.windowSeconds;
  return {
    counterKey: `ratelimit:${spec.scope}:${spec.identifier}:${windowStartSeconds}`,
    retryAfterSeconds: Math.max(1, windowResetSeconds - nowSeconds),
  };
}

/**
 * Consume one unit against the limit and report whether the caller is allowed.
 * Use this for the primary throttle on an endpoint (login-by-IP, register,
 * relay-by-user), where every request should count.
 */
export async function enforceRateLimit(options: {
  scope: string;
  identifier: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const { scope, identifier, limit, windowSeconds } = options;
  const redis = getRedis();
  const { counterKey, retryAfterSeconds } = resolveWindow({
    scope,
    identifier,
    windowSeconds,
  });

  let currentCount: number;
  try {
    currentCount = await redis.incr(counterKey);
  } catch {
    // Fail open: never block a real user because the store is unavailable.
    return { allowed: true, limit, remaining: limit, retryAfterSeconds: 0 };
  }

  // Attach the TTL exactly once, on the hit that created the bucket.
  if (currentCount === 1) {
    try {
      await redis.expire(counterKey, windowSeconds);
    } catch {
      // Best effort: a missing TTL only risks one orphaned counter key that
      // becomes irrelevant once the window rolls over to a new key.
    }
  }

  return {
    allowed: currentCount <= limit,
    limit,
    remaining: Math.max(0, limit - currentCount),
    retryAfterSeconds,
  };
}

/**
 * Read the current window's count WITHOUT consuming it. Use this to gate an
 * action before knowing whether it will count (e.g. check an account's failed
 * -login budget before verifying the password).
 */
export async function checkRateLimit(options: {
  scope: string;
  identifier: string;
  limit: number;
  windowSeconds: number;
}): Promise<RateLimitResult> {
  const { scope, identifier, limit, windowSeconds } = options;
  const redis = getRedis();
  const { counterKey, retryAfterSeconds } = resolveWindow({
    scope,
    identifier,
    windowSeconds,
  });

  let currentCount: number;
  try {
    currentCount = (await redis.get<number>(counterKey)) ?? 0;
  } catch {
    return { allowed: true, limit, remaining: limit, retryAfterSeconds: 0 };
  }

  return {
    allowed: currentCount < limit,
    limit,
    remaining: Math.max(0, limit - currentCount),
    retryAfterSeconds,
  };
}

/**
 * Increment a window counter by one (with TTL on first hit) without evaluating
 * the limit. Pair with {@link checkRateLimit} to only count failures — e.g.
 * record a bad password attempt so successful logins never accrue toward the
 * account lockout budget.
 */
export async function recordRateLimitHit(options: {
  scope: string;
  identifier: string;
  windowSeconds: number;
}): Promise<void> {
  const redis = getRedis();
  const { counterKey } = resolveWindow(options);
  try {
    const currentCount = await redis.incr(counterKey);
    if (currentCount === 1) {
      await redis.expire(counterKey, options.windowSeconds);
    }
  } catch {
    // Best effort; failing to record a hit must not break the request flow.
  }
}

/**
 * Best-effort client IP extraction from proxy headers. Falls back to "unknown"
 * so a single anonymous bucket still limits header-less callers.
 *
 * NOTE: `x-forwarded-for` is client-spoofable on direct connections. Only trust
 * it behind a proxy/CDN (Vercel, Cloudflare) that overwrites it with the real
 * edge IP; otherwise IP-scoped limits can be bypassed by forging the header.
 */
export function getClientIpFromHeaders(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstHop = forwardedFor.split(",")[0]?.trim();
    if (firstHop) return firstHop;
  }
  return (
    headers.get("x-real-ip") ||
    headers.get("cf-connecting-ip") ||
    "unknown"
  );
}
