import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  createApiKey,
  listUserApiKeys,
  normalizeModelAccess,
} from "@/lib/api-key-store";
import { getQuota } from "@/lib/quota-store";
import { getEnabledModelConfigs } from "@/lib/api-config-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";

/**
 * GET  -> current user's keys (metadata only) + credit quota snapshot
 * POST -> create a new key; returns plaintext key ONCE
 */
export async function GET() {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    const [keys, quota, modelConfigs] = await Promise.all([
      listUserApiKeys(currentUser.id),
      getQuota(currentUser.id),
      getEnabledModelConfigs(),
    ]);

    return NextResponse.json({
      keys,
      quota,
      models: modelConfigs.map((model) => ({ id: model.id, label: model.label })),
    });
  } catch (error) {
    console.error("[api/keys] GET failed", error);
    return NextResponse.json({ error: "获取密钥失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 });
    }

    // 邮箱绑定门禁:老账号(验证码上线前注册)必须先在站内完成邮箱绑定,
    // 才能继续创建 API 密钥 —— 防止匿名一次性邮箱账号无限开 key。
    if (!currentUser.emailVerified && !currentUser.isAdmin) {
      return NextResponse.json(
        { error: "请先在页面顶部横幅完成邮箱绑定，再创建 API 密钥" },
        { status: 403 },
      );
    }

    const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const body = bodyResult.body as { name?: string; modelAccess?: unknown };
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 40)
        : "默认密钥";
    const modelAccess = normalizeModelAccess(body.modelAccess);

    const { record, plaintextKey } = await createApiKey(
      currentUser.id,
      name,
      modelAccess,
    );

    return NextResponse.json(
      {
        key: record,
        // Shown exactly once — client must copy it now.
        plaintextKey,
        message: "密钥已创建，请立即复制保存，仅显示一次",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[api/keys] POST failed", error);
    return NextResponse.json({ error: "创建密钥失败" }, { status: 500 });
  }
}
