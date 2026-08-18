import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { markEmailVerified } from "@/lib/user-store";
import { verifyEmailCode } from "@/lib/email-code-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";

const verifySchema = z.object({
  code: z
    .string("请输入邮箱验证码")
    .trim()
    .regex(/^\d{6}$/, "请输入 6 位邮箱验证码"),
});

/**
 * POST /api/auth/verify-email { code }
 * 老账号补绑邮箱:校验发到本人注册邮箱的验证码,通过则 emailVerified=true。
 */
export async function POST(request: Request) {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  if (currentUser.emailVerified) {
    return NextResponse.json({ ok: true, message: "邮箱已完成绑定" });
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const parsed = verifySchema.safeParse(bodyResult.body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "验证码无效" },
      { status: 400 },
    );
  }

  const result = await verifyEmailCode(currentUser.email, parsed.data.code);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  await markEmailVerified(currentUser.id);
  return NextResponse.json({ ok: true, message: "邮箱绑定成功" });
}
