import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  listNotifications,
  markAllRead,
  markRead,
} from "@/lib/notification-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  -> 当前登录用户的通知列表(最新 50 条)+ 未读数。
 * POST -> { action: "markAllRead" } 或 { action: "markRead", id }。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  try {
    const data = await listNotifications(user.id);
    return NextResponse.json(data);
  } catch (error) {
    console.error("[notifications] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as { action?: string; id?: string };

  try {
    if (body.action === "markAllRead") {
      await markAllRead(user.id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "markRead" && typeof body.id === "string" && body.id) {
      await markRead(user.id, body.id);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "未知操作" }, { status: 400 });
  } catch (error) {
    console.error("[notifications] POST failed", error);
    return NextResponse.json({ error: "操作失败" }, { status: 500 });
  }
}
