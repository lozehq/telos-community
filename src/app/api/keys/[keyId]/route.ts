import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  revokeApiKey,
  setApiKeyModelAccess,
  normalizeModelAccess,
} from "@/lib/api-key-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";

/**
 * DELETE -> revoke a key owned by the current user.
 */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ keyId: string }> },
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const { keyId } = await context.params;
    const revoked = await revokeApiKey(currentUser.id, keyId);
    if (!revoked) {
      return NextResponse.json(
        { error: "密钥不存在或无权操作" },
        { status: 404 },
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[api/keys/:id] DELETE failed", error);
    return NextResponse.json({ error: "吊销密钥失败" }, { status: 500 });
  }
}

/**
 * PATCH -> 更新密钥的模型访问限制(仅限本人的密钥)。
 * Body: { modelAccess?: { mode: "allow"|"deny", models: string[] } }
 * modelAccess 缺省/非法 = 清除限制(全部可用)。
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ keyId: string }> },
) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }
    const { keyId } = await context.params;
    const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const modelAccess = normalizeModelAccess(
      (bodyResult.body as { modelAccess?: unknown }).modelAccess,
    );
    const ok = await setApiKeyModelAccess(currentUser.id, keyId, modelAccess);
    if (!ok) {
      return NextResponse.json(
        { error: "密钥不存在或无权操作" },
        { status: 404 },
      );
    }
    return NextResponse.json({ ok: true, modelAccess });
  } catch (error) {
    console.error("[api/keys/:id] PATCH failed", error);
    return NextResponse.json({ error: "更新模型权限失败" }, { status: 500 });
  }
}
