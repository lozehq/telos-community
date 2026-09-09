import { NextResponse } from "next/server";
import { checkAllModels } from "@/lib/model-health";
import { unauthorizedCronResponse } from "@/lib/cron-auth";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Scheduled model-health probe (Vercel Cron).
 * Protected by CRON_SECRET: Vercel cron sends `Authorization: Bearer <secret>`.
 */
export async function GET(request: Request) {
  const unauthorized = unauthorizedCronResponse(request, "cron/model-health");
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const summary = await checkAllModels();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[cron/model-health] failed", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
