import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import {
  getKeyAccessOverview,
  getKeyAccessDetail,
} from "@/lib/admin";
import { banIp, unbanIp } from "@/lib/ip-access-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  -> key-access overview (accounts + keys + banned IPs). Pass ?keyId= to
 *         get the per-IP breakdown for a single key.
 * POST -> ban or unban an IP. Body: { action: "ban"|"unban", ip, keyId?, reason? }
 */
export async function GET(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const keyId = searchParams.get("keyId");

  try {
    if (keyId) {
      const detail = await getKeyAccessDetail(keyId);
      return NextResponse.json(detail);
    }
    const overview = await getKeyAccessOverview();
    return NextResponse.json(overview);
  } catch (error) {
    console.error("[admin/key-access] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    ip?: string;
    keyId?: string;
    reason?: string;
  };

  const ip = typeof body.ip === "string" ? body.ip.trim() : "";
  if (!ip) {
    return NextResponse.json({ error: "缺少 IP" }, { status: 400 });
  }

  try {
    if (body.action === "ban") {
      await banIp({
        ip,
        keyId: body.keyId || undefined,
        reason: body.reason,
        by: admin.email,
      });
      return NextResponse.json({ ok: true });
    }
    if (body.action === "unban") {
      await unbanIp({ ip, keyId: body.keyId || undefined });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "未知操作" }, { status: 400 });
  } catch (error) {
    console.error("[admin/key-access] POST failed", error);
    return NextResponse.json({ error: "操作失败" }, { status: 500 });
  }
}
