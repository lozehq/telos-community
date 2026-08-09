import { NextResponse, type NextRequest } from "next/server";

const SKIP_PREFIXES = [
  "/api/analytics/collect",
  "/_next",
  "/favicon.ico",
  "/brand/",
  "/robots.txt",
  "/sitemap",
];

function shouldTrackPath(pathname: string): boolean {
  // Never track API traffic; auth must not compete with analytics ingest.
  if (pathname.startsWith("/api/")) {
    return false;
  }
  return !SKIP_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function extractClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0]?.trim() || "unknown";
  }
  return (
    request.headers.get("x-real-ip") ||
    request.headers.get("cf-connecting-ip") ||
    "unknown"
  );
}

/**
 * Edge middleware: non-blocking page-view ingest via internal API.
 * Geo comes from Vercel request headers when deployed.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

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
     * Match page routes only. Exclude API + static assets so auth/register
     * never waits on analytics middleware side-effects.
     */
    "/((?!api|_next/static|_next/image|favicon.ico|brand/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
