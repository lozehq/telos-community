import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { loginFormSchema } from "@/lib/auth-schemas";
import { createSessionToken, setSessionCookie } from "@/lib/auth";
import {
  findUserByEmail,
  getFounderRankByUserId,
  toPublicUserProfile,
} from "@/lib/user-store";

export async function POST(request: Request) {
  try {
    const requestBody = await request.json();
    const parsedBody = loginFormSchema.safeParse(requestBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? "登录信息无效",
        },
        { status: 400 },
      );
    }

    const { email, password } = parsedBody.data;
    const existingUser = await findUserByEmail(email);
    if (!existingUser) {
      return NextResponse.json(
        { error: "邮箱或密码不正确" },
        { status: 401 },
      );
    }

    const passwordMatches = await compare(password, existingUser.passwordHash);
    if (!passwordMatches) {
      return NextResponse.json(
        { error: "邮箱或密码不正确" },
        { status: 401 },
      );
    }

    const founderRank = existingUser.isEarlyMember
      ? await getFounderRankByUserId(existingUser.id)
      : null;
    const publicProfile = toPublicUserProfile(existingUser, founderRank);
    const sessionToken = await createSessionToken(publicProfile);
    await setSessionCookie(sessionToken);

    return NextResponse.json({
      user: publicProfile,
      message: "登录成功",
    });
  } catch (error) {
    console.error("login failed", error);
    return NextResponse.json({ error: "登录失败，请稍后重试" }, { status: 500 });
  }
}
