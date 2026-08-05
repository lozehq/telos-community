import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { checkAllModels } from "@/lib/model-health";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Manual "check all models" trigger for admins (fallback for Hobby cron limits).
 */
export async function POST() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  try {
    const summary = await checkAllModels();
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    console.error("[admin/model-health] failed", error);
    return NextResponse.json({ error: "检测失败" }, { status: 500 });
  }
}
