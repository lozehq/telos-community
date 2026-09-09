import { NextResponse } from "next/server";
import { recordPageView } from "@/lib/analytics-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";

function isAuthorizedIngest(request: Request): boolean {
  // Dedicated ingest secret only (no AUTH_SECRET fallback). When it is unset,
  // ingest stays open because page-view tracking is non-critical; forged views
  // can at worst add noise. Set ANALYTICS_INGEST_SECRET to lock it down.
  const expectedSecret = process.env.ANALYTICS_INGEST_SECRET || "";
  if (!expectedSecret) {
    return true;
  }
  const providedSecret = request.headers.get("x-telos-ingest-secret") ?? "";
  return providedSecret === expectedSecret;
}

export async function POST(request: Request) {
  try {
    if (!isAuthorizedIngest(request)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }

    // Same size guard as every other mutation route: this endpoint is
    // CSRF-exempt and open by default, so an unbounded body would be a cheap
    // IO/CPU amplifier against the full-file analytics rewrite.
    const parsed = await readJsonBody(request, BODY_LIMITS.standard);
    if (!parsed.ok) {
      return parsed.response;
    }
    const body = parsed.body as {
      path?: string;
      method?: string;
      ip?: string;
      country?: string;
      region?: string;
      city?: string;
      userAgent?: string;
      referer?: string;
    };

    if (!body.path || typeof body.path !== "string") {
      return NextResponse.json({ error: "path required" }, { status: 400 });
    }

    // Prefer edge-provided IP; fall back to request headers on direct calls.
    const headerIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "";

    await recordPageView({
      path: body.path,
      method: body.method,
      ip: body.ip || headerIp || "unknown",
      country:
        body.country ||
        request.headers.get("x-vercel-ip-country") ||
        undefined,
      region:
        body.region ||
        request.headers.get("x-vercel-ip-country-region") ||
        undefined,
      city: body.city || request.headers.get("x-vercel-ip-city") || undefined,
      userAgent: body.userAgent || request.headers.get("user-agent") || undefined,
      referer: body.referer || request.headers.get("referer") || undefined,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.warn("[analytics/collect] failed", error);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
