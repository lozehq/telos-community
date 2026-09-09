import { NextResponse } from "next/server";
import { refreshLeaderboard } from "@/lib/leaderboard-store";
import { unauthorizedCronResponse } from "@/lib/cron-auth";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Scheduled leaderboard refresh (Vercel Cron).
 * Protected by CRON_SECRET: Vercel cron sends `Authorization: Bearer <secret>`.
 */
export async function GET(request: Request) {
  const unauthorized = unauthorizedCronResponse(request, "cron/leaderboard");
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const summary = await refreshLeaderboard();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[cron/leaderboard] failed", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
