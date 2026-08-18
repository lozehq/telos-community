import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { listUsersForAdmin } from "@/lib/user-store";
import { listUserApiKeys } from "@/lib/api-key-store";
import { getKeyPlan, setKeyPlan, getKeyPlanUsage } from "@/lib/key-plan-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  -> list every API key with its configured plan + current window usage
 * POST -> set a key's plan. Body: { keyId, h5?, week?, month? }
 *         Values are credits; omit or set 0 to remove that window limit.
 */
export async function GET() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  try {
    const users = await listUsersForAdmin();
    const rows: Array<{
      keyId: string;
      keyPrefix: string;
      name: string;
      ownerUserId: string;
      ownerEmail: string;
      ownerDisplayName: string;
      plan: Awaited<ReturnType<typeof getKeyPlan>>;
      usage: Awaited<ReturnType<typeof getKeyPlanUsage>>["windows"];
    }> = [];

    for (const user of users) {
      const keys = await listUserApiKeys(user.id);
      for (const key of keys) {
        const [plan, usage] = await Promise.all([
          getKeyPlan(key.keyId),
          getKeyPlanUsage(key.keyId),
        ]);
        rows.push({
          keyId: key.keyId,
          keyPrefix: key.prefix,
          name: key.name,
          ownerUserId: user.id,
          ownerEmail: user.email,
          ownerDisplayName: user.displayName,
          plan,
          usage: usage.windows,
        });
      }
    }

    return NextResponse.json({ keys: rows });
  } catch (error) {
    console.error("[admin/key-plan] GET failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as {
    keyId?: string;
    h5?: number;
    week?: number;
    month?: number;
  };

  const keyId = typeof body.keyId === "string" ? body.keyId.trim() : "";
  if (!keyId) {
    return NextResponse.json({ error: "缺少 keyId" }, { status: 400 });
  }

  const plan: { h5?: number; week?: number; month?: number } = {};
  if (typeof body.h5 === "number" && body.h5 > 0) plan.h5 = body.h5;
  if (typeof body.week === "number" && body.week > 0) plan.week = body.week;
  if (typeof body.month === "number" && body.month > 0) plan.month = body.month;

  try {
    await setKeyPlan(keyId, plan);
    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    console.error("[admin/key-plan] POST failed", error);
    return NextResponse.json({ error: "保存失败" }, { status: 500 });
  }
}
