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
import { enforceRateLimit, getClientIpFromHeaders } from "@/lib/rate-limit";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export async function POST(request: Request) {
  try {
    // Throttle by client IP so bots can't mass-register to farm founder ranks.
    // Fail closed: a store outage must not open an unlimited register window.
    const rateLimit = await enforceRateLimit({
      scope: "register",
      identifier: getClientIpFromHeaders(request.headers),
      limit: 5,
      windowSeconds: 3600,
      failClosed: true,
    });
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "注册过于频繁，请稍后再试" },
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
    const parsedBody = registerFormSchema.safeParse(bodyResult.body);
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
        ? `注册成功。你是第 ${founderRank} 位创始成员。`
        : "注册成功。",
    });
  } catch (error) {
    console.error("register failed", error);
    return NextResponse.json({ error: "注册失败，请稍后重试" }, { status: 500 });
  }
}
