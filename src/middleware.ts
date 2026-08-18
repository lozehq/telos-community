import { NextResponse, type NextRequest } from "next/server";

const SKIP_PREFIXES = [
  "/api/analytics/collect",
  "/_next",
  "/favicon.ico",
  "/brand/",
  "/robots.txt",
  "/sitemap",
];

/**
 * Cookie-authenticated mutation endpoints that must be CSRF-protected.
 * The public relay (/api/v1/*) uses Bearer/x-api-key auth (immune to CSRF
 * since browsers never attach those headers cross-origin) and is exempt.
 * The analytics ingest endpoint uses a shared secret header and is exempt.
 */
const CSRF_EXEMPT_PREFIXES = [
  "/api/v1/",
  "/api/analytics/collect",
  "/api/cron/",
];

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function shouldTrackPath(pathname: string): boolean {
  // Never track API traffic; auth must not compete with analytics ingest.
  if (pathname.startsWith("/api/")) {
    return false;
  }
  return !SKIP_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function extractClientIp(request: NextRequest): string {
  // 与 lib/rate-limit.ts 同序:x-real-ip 由边缘覆盖写入(可信),优先于
  // 客户端可伪造的 XFF 首跳。此处仅用于访问统计,不影响风控。
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0]?.trim() || "unknown";
  }
  return "unknown";
}

/**
 * CSRF guard for cookie-authenticated mutations. Browsers always attach
 * cookies on cross-origin requests, so we verify the request originates from
 * our own origin using headers that browsers set and attackers cannot forge:
 *
 * 1. `Sec-Fetch-Site: same-origin | same-site | none` → allow (modern browsers)
 * 2. `Origin` header matches the request origin → allow (all browsers on POST)
 * 3. Neither header present → allow (non-browser clients like curl/Postman
 *    don't send Origin; they also don't have the session cookie)
 *
 * This complements SameSite=Lax cookies: Lax already blocks cross-site POST
 * cookie attachment in modern browsers, so this is defense-in-depth for older
 * browsers and non-standard clients.
 */
function checkCsrf(request: NextRequest): NextResponse | null {
  if (!MUTATION_METHODS.has(request.method)) {
    return null;
  }

  const { pathname } = request.nextUrl;
  if (CSRF_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }

  const fetchSite = request.headers.get("sec-fetch-site");
  if (
    fetchSite === "same-origin" ||
    fetchSite === "same-site" ||
    fetchSite === "none"
  ) {
    return null;
  }
  // cross-site is explicitly hostile — reject immediately.
  if (fetchSite === "cross-site") {
    return NextResponse.json(
      { error: "跨站请求被拒绝" },
      { status: 403 },
    );
  }

  // Fall back to Origin comparison when Sec-Fetch-Site is absent (older browsers).
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== request.nextUrl.host) {
        return NextResponse.json(
          { error: "跨站请求被拒绝" },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json(
        { error: "跨站请求被拒绝" },
        { status: 403 },
      );
    }
  }

  return null;
}

/**
 * Edge middleware: non-blocking page-view ingest via internal API.
 * Geo comes from Vercel request headers when deployed.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // CSRF check runs on ALL mutation requests (page + API routes).
  const csrfRejection = checkCsrf(request);
  if (csrfRejection) {
    return csrfRejection;
  }

  if (request.method === "GET" && shouldTrackPath(pathname)) {
    const collectUrl = new URL("/api/analytics/collect", request.nextUrl.origin);
    // Dedicated ingest secret only — never reuse AUTH_SECRET here so the
    // session-signing key is not spread across unrelated subsystems.
    const ingestSecret = process.env.ANALYTICS_INGEST_SECRET || "";

    const payload = {
      path: pathname,
      method: request.method,
      ip: extractClientIp(request),
      country:
        request.headers.get("x-vercel-ip-country") ||
        request.headers.get("cf-ipcountry") ||
        "",
      region: request.headers.get("x-vercel-ip-country-region") || "",
      city: request.headers.get("x-vercel-ip-city") || "",
      userAgent: request.headers.get("user-agent") || "",
      referer: request.headers.get("referer") || "",
    };

    // Fire-and-forget; do not block navigation.
    void fetch(collectUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-telos-ingest-secret": ingestSecret,
      },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // ignore network errors on edge
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match page routes AND API routes. API routes are included so the CSRF
     * guard can protect cookie-authenticated mutations; static assets and
     * images are still excluded.
     */
    "/((?!_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
