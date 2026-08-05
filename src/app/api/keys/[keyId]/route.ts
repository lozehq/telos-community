import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { revokeApiKey } from "@/lib/api-key-store";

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
