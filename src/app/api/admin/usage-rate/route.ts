import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import {
  getAccountRate,
  getKeyRate,
  setAccountRate,
  setKeyRate,
} from "@/lib/usage-rate-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET  -> ?userId= or ?keyId= returns that entity's current rate.
 * POST -> set a rate. Body: { userId?, keyId?, rate } — rate <= 0 or null clears
 *         a key-level override (falls back to account rate).
 */
export async function GET(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId");
  const keyId = searchParams.get("keyId");

  try {
    if (keyId) {
      const rate = await getKeyRate(keyId);
      return NextResponse.json({ keyId, rate });
    }
    if (userId) {
      const rate = await getAccountRate(userId);
      return NextResponse.json({ userId, rate });
    }
    return NextResponse.json({ error: "缺少 userId 或 keyId" }, { status: 400 });
  } catch (error) {
    console.error("[admin/usage-rate] GET failed", error);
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
    userId?: string;
    keyId?: string;
    rate?: number | null;
  };

  try {
    if (body.keyId) {
      const rate = await setKeyRate(body.keyId, body.rate ?? null);
      return NextResponse.json({ ok: true, keyId: body.keyId, rate });
    }
    if (body.userId) {
      if (typeof body.rate !== "number") {
        return NextResponse.json({ error: "缺少 rate" }, { status: 400 });
      }
      const rate = await setAccountRate(body.userId, body.rate);
      return NextResponse.json({ ok: true, userId: body.userId, rate });
    }
    return NextResponse.json({ error: "缺少 userId 或 keyId" }, { status: 400 });
  } catch (error) {
    console.error("[admin/usage-rate] POST failed", error);
    return NextResponse.json({ error: "保存失败" }, { status: 500 });
  }
}
