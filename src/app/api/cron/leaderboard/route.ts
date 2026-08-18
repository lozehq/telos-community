import { NextResponse } from "next/server";
import { refreshLeaderboard } from "@/lib/leaderboard-store";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Scheduled leaderboard refresh (Vercel Cron).
 * Protected by CRON_SECRET: Vercel cron sends `Authorization: Bearer <secret>`.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  try {
    const summary = await refreshLeaderboard();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[cron/leaderboard] failed", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
