import { hash } from "bcryptjs";
import { NextResponse } from "next/server";
import { registerFormSchema } from "@/lib/auth-schemas";
import {
  createSessionToken,
  isWithinEarlyMemberWindow,
  setSessionCookie,
} from "@/lib/auth";
import {
  createUser,
  findUserByEmail,
  getFounderRankByUserId,
  toPublicUserProfile,
} from "@/lib/user-store";

export async function POST(request: Request) {
  try {
    const requestBody = await request.json();
    const parsedBody = registerFormSchema.safeParse(requestBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? "注册信息无效",
        },
        { status: 400 },
      );
    }

    const { displayName, email, password } = parsedBody.data;
    const existingUser = await findUserByEmail(email);
    if (existingUser) {
      return NextResponse.json(
        { error: "该邮箱已注册，请直接登录" },
        { status: 409 },
      );
    }

    const passwordHash = await hash(password, 10);
    const isEarlyMember = isWithinEarlyMemberWindow();
    const createdUser = await createUser({
      displayName,
      email,
      passwordHash,
      isEarlyMember,
    });
    const founderRank = isEarlyMember
      ? await getFounderRankByUserId(createdUser.id)
      : null;
    const publicProfile = toPublicUserProfile(createdUser, founderRank);
    const sessionToken = await createSessionToken(publicProfile);
    await setSessionCookie(sessionToken);

    return NextResponse.json({
      user: publicProfile,
      message: isEarlyMember && founderRank
        ? `Registration successful. You are No.${founderRank} Founder.`
        : "Registration successful.",
    });
  } catch (error) {
    console.error("register failed", error);
    return NextResponse.json({ error: "注册失败，请稍后重试" }, { status: 500 });
  }
}
