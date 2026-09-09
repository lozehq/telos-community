import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

/**
 * Cron endpoint guard. Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`.
 *
 * Fails CLOSED in production when CRON_SECRET is unset (mirrors AUTH_SECRET in
 * lib/auth.ts): an open cron endpoint lets anyone trigger upstream model probes
 * at will — a direct cost-amplification vector. Development without the
 * secret stays open for local iteration.
 *
 * The secret comparison is constant-time.
 */
export function unauthorizedCronResponse(
  request: Request,
  routeLabel: string,
): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      console.error(
        `[${routeLabel}] CRON_SECRET is not set — refusing unauthenticated run (fail closed)`,
      );
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    return null;
  }

  const provided = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  // Length check first — timingSafeEqual throws when lengths differ.
  const authorized =
    provided.length === expected.length &&
    timingSafeEqual(Buffer.from(provided, "utf8"), expected);
  if (!authorized) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}
