import { NextResponse } from "next/server";
import { z } from "zod";
import { enforceRateLimit, getClientIpFromHeaders } from "@/lib/rate-limit";
import { findUserByEmail } from "@/lib/user-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";
import {
  isEmailConfigured,
  sendAlreadyRegisteredEmail,
  sendVerificationCodeEmail,
} from "@/lib/email";
import { createEmailCode, startSendCooldown } from "@/lib/email-code-store";

export const runtime = "nodejs";
export const maxDuration = 30;

const sendCodeSchema = z.object({
  email: z.string().trim().email("请输入有效邮箱"),
});

/**
 * POST /api/auth/send-code { email }
 * 发送 6 位注册验证码。限流:每 IP 10 次/小时 + 每邮箱 60s 冷却。
 * 防枚举:已注册邮箱不再返回 409,而是收到"你已有账号"提醒邮件,
 * 对外响应与未注册邮箱完全一致(状态码与报文逐字节相同)。
 */
export async function POST(request: Request) {
  const rateLimit = await enforceRateLimit({
    scope: "send-code",
    identifier: getClientIpFromHeaders(request.headers),
    limit: 10,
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

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const parsed = sendCodeSchema.safeParse(bodyResult.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "邮箱无效" },
      { status: 400 },
    );
  }
  const email = parsed.data.email.trim().toLowerCase();

  // 防枚举:已注册邮箱与新邮箱走完全相同的对外路径。
  const existingUser = await findUserByEmail(email);

  const maySend = await startSendCooldown(email);
  if (!maySend) {
    return NextResponse.json(
      { error: "验证码已发送，60 秒后可重新获取" },
      { status: 429 },
    );
  }

  // 配置检查放在冷却之前,避免 SMTP 未配置时白白烧掉 60 秒冷却。
  if (!isEmailConfigured()) {
    return NextResponse.json(
      { error: "邮件服务暂未配置，请联系管理员" },
      { status: 503 },
    );
  }

  if (existingUser) {
    // 已注册:发"你已有账号"提醒邮件(不是验证码)。两个分支的失败路径
    // 也必须一致(同样 502),否则 SMTP 报错就变成可探测的枚举信号。
    try {
      await sendAlreadyRegisteredEmail(email);
    } catch (error) {
      console.error("[send-code] already-registered notice failed", error);
      return NextResponse.json(
        { error: "邮件发送失败，请稍后重试" },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, message: "验证码已发送，请查收邮件" });
  }

  const code = await createEmailCode(email);
  try {
    await sendVerificationCodeEmail(email, code);
  } catch (error) {
    console.error("[send-code] SMTP send failed", error);
    return NextResponse.json(
      { error: "邮件发送失败，请稍后重试" },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true, message: "验证码已发送，请查收邮件" });
}
