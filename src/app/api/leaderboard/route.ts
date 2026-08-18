import { NextResponse } from "next/server";
import { getLeaderboard } from "@/lib/leaderboard-store";

export const runtime = "nodejs";

/**
 * Public read endpoint for the intelligence leaderboard. Serves the Redis
 * cache (lazily refreshed when stale) so the third-party source is never
 * hit directly by browsers.
 */
export async function GET() {
  const payload = await getLeaderboard();
  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
