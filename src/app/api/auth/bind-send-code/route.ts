import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { enforceRateLimit } from "@/lib/rate-limit";
import { isEmailConfigured, sendVerificationCodeEmail } from "@/lib/email";
import { createEmailCode, startSendCooldown } from "@/lib/email-code-store";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * POST /api/auth/bind-send-code
 * 给【当前登录账号自己的注册邮箱】发绑定验证码(老账号补绑用)。
 * 不接受 email 参数 —— 验证码只发往账号登记邮箱,杜绝被用来轰炸他人邮箱。
 * 限流:每账号 5 次/小时 + 60s 冷却。
 */
export async function POST() {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  if (currentUser.emailVerified) {
    return NextResponse.json(
      { error: "该账号邮箱已完成绑定，无需重复验证" },
      { status: 400 },
    );
  }

  const rateLimit = await enforceRateLimit({
    scope: "bind-send-code",
    identifier: currentUser.id,
    limit: 5,
    windowSeconds: 3600,
    failClosed: true,
  });
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "发送过于频繁，请稍后再试" },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      },
    );
  }

  const maySend = await startSendCooldown(currentUser.email);
  if (!maySend) {
    return NextResponse.json(
      { error: "验证码已发送，60 秒后可重新获取" },
      { status: 429 },
    );
  }

  if (!isEmailConfigured()) {
    return NextResponse.json(
      { error: "邮件服务暂未配置，请联系管理员" },
      { status: 503 },
    );
  }

  const code = await createEmailCode(currentUser.email);
  try {
    await sendVerificationCodeEmail(currentUser.email, code);
  } catch (error) {
    console.error("[bind-send-code] SMTP send failed", error);
    return NextResponse.json(
      { error: "邮件发送失败，请稍后重试" },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    message: `验证码已发送至 ${currentUser.email}，请查收`,
  });
}
