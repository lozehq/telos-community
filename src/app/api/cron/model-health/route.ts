import { NextResponse } from "next/server";
import { checkAllModels } from "@/lib/model-health";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Scheduled model-health probe (Vercel Cron).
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
    const summary = await checkAllModels();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[cron/model-health] failed", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
