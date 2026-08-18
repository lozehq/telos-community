import { getRedis } from "@/lib/redis";

/**
 * Fixed-window rate limiter backed by the shared Redis layer.
 *
 * Counting is atomic: each hit does a single INCR (returning the post-increment
 * value), so concurrent requests get distinct increasing counts — no lost
 * updates and no overshoot beyond the configured limit. The window's start
 * timestamp is encoded in the key; a TTL is attached on the first hit so old
 * buckets self-expire.
 *
 * Fallback behaviour on Redis errors:
 * - Default (fail-open): a store outage never locks real users out.
 * - `failClosed: true` (login/register/relay): the request is rejected so an
 *   attacker cannot disable the store to bypass throttling. A process-local
 *   in-memory counter still enforces the limit per instance, so even a full
 *   Redis outage keeps partial protection rather than going wide open.
 *
 * IMPORTANT: this is only fully effective with a SHARED durable backend
 * (REDIS_URL or Upstash). With the in-memory fallback, counts are per-process
 * and do not hold across serverless instances — set a real Redis in production.
 */

/**
 * Process-local fallback counters used when Redis is unreachable. Limits are
 * enforced per instance — weaker than shared Redis but strictly better than
 * the previous fail-open behaviour where a store outage removed all limits.
 */
const localFallbackCounters = new Map<
  string,
  { count: number; resetAtMs: number }
>();

function consumeLocalFallback(
  counterKey: string,
  limit: number,
  windowSeconds: number,
): { count: number; retryAfterSeconds: number } {
  const nowMs = Date.now();
  const existing = localFallbackCounters.get(counterKey);
  if (existing && existing.resetAtMs > nowMs) {
    existing.count += 1;
    return {
      count: existing.count,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
    };
  }
  const resetAtMs = nowMs + windowSeconds * 1000;
  localFallbackCounters.set(counterKey, { count: 1, resetAtMs });
  // Prevent unbounded growth: opportunistically drop expired buckets.
  if (localFallbackCounters.size > 10_000) {
    for (const [key, bucket] of localFallbackCounters) {
      if (bucket.resetAtMs <= nowMs) localFallbackCounters.delete(key);
    }
  }
  return { count: 1, retryAfterSeconds: windowSeconds };
}

function peekLocalFallback(
  counterKey: string,
): { count: number; retryAfterSeconds: number } {
  const nowMs = Date.now();
  const existing = localFallbackCounters.get(counterKey);
  if (!existing || existing.resetAtMs <= nowMs) {
    return { count: 0, retryAfterSeconds: 0 };
  }
  return {
    count: existing.count,
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
  };
}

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
  /**
   * When true, a Redis outage rejects the request instead of allowing it.
   * Use for credential/auth endpoints where unlimited access during a store
   * outage is worse than a temporary availability hit. A per-instance memory
   * counter still applies the limit, so protection degrades rather than
   * disappearing.
   */
  failClosed?: boolean;
}): Promise<RateLimitResult> {
  const { scope, identifier, limit, windowSeconds, failClosed } = options;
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
    const fallback = consumeLocalFallback(counterKey, limit, windowSeconds);
    if (failClosed) {
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: fallback.retryAfterSeconds,
      };
    }
    // Fail open but still count locally so a sustained outage does not mean
    // unlimited requests from this instance.
    return {
      allowed: fallback.count <= limit,
      limit,
      remaining: Math.max(0, limit - fallback.count),
      retryAfterSeconds: fallback.retryAfterSeconds,
    };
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
    const fallback = peekLocalFallback(counterKey);
    return {
      allowed: fallback.count < limit,
      limit,
      remaining: Math.max(0, limit - fallback.count),
      retryAfterSeconds: fallback.retryAfterSeconds,
    };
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
  // 部署拓扑是 nginx / Vercel → 本服务:x-real-ip 由边缘覆盖写入(可信);
  // X-Forwarded-For 在 nginx 侧是 $proxy_add_x_forwarded_for 追加语义,
  // 客户端伪造的 XFF 会出现在最前面 —— 必须先取 x-real-ip,再看 XFF 首跳,
  // 否则 IP 限流/封禁可用伪造头绕过。cf-connecting-ip 仅在套 CF 时可信。
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstHop = forwardedFor.split(",")[0]?.trim();
    if (firstHop) return firstHop;
  }
  return "unknown";
}
