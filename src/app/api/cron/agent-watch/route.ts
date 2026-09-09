import { NextResponse } from "next/server";
import { runWatchAndNotify } from "@/lib/agent/watch";
import { unauthorizedCronResponse } from "@/lib/cron-auth";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * 每小时的后台监控检查(Vercel Cron,见 vercel.json)。
 * 受 CRON_SECRET 保护;命中规则时通过 LLM 撰写摘要邮件发给管理员。
 * dev 下(无 secret)可直接 curl 触发测试。
 */
export async function GET(request: Request) {
  const unauthorized = unauthorizedCronResponse(request, "cron/agent-watch");
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const last = await runWatchAndNotify();
    return NextResponse.json({
      ok: true,
      ranAt: last.ranAt,
      findings: last.findings.length,
      emailedTo: last.emailedTo,
      note: last.note ?? null,
    });
  } catch (error) {
    console.error("[cron/agent-watch] failed", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
