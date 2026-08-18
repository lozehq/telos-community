import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { loginFormSchema } from "@/lib/auth-schemas";
import { createSessionToken, setSessionCookie } from "@/lib/auth";
import {
  findUserByEmail,
  getFounderRankByUserId,
  normalizeEmail,
  toPublicUserProfile,
} from "@/lib/user-store";
import {
  checkRateLimit,
  enforceRateLimit,
  getClientIpFromHeaders,
  recordRateLimitHit,
} from "@/lib/rate-limit";
import {
  recordAssociation,
  recordDeviceAssociation,
  recordDeviceFlags,
} from "@/lib/assoc-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

// Per-account failed-attempt budget: resists distributed credential stuffing
// (many IPs, one account) that the IP-scoped limit alone cannot see. Only
// FAILED attempts count, so normal logins never trip it. Tradeoff: an attacker
// who knows an email can lock out that account's logins for the window; the
// threshold is kept generous to make accidental lockouts unlikely.
const ACCOUNT_FAILURE_LIMIT = 10;
const ACCOUNT_FAILURE_WINDOW_SECONDS = 900;

export async function POST(request: Request) {
  try {
    // Throttle by client IP to blunt single-source brute-forcing. Fail closed:
    // a store outage must not open an unlimited login window.
    const rateLimit = await enforceRateLimit({
      scope: "login",
      identifier: getClientIpFromHeaders(request.headers),
      limit: 10,
      windowSeconds: 300,
      failClosed: true,
    });
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "登录尝试过于频繁，请稍后再试" },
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
    const parsedBody = loginFormSchema.safeParse(bodyResult.body);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? "登录信息无效",
        },
        { status: 400 },
      );
    }

    const { email, password } = parsedBody.data;
    const accountId = normalizeEmail(email);

    // Block if this account has already exhausted its failed-attempt budget,
    // regardless of which IP the attempts came from.
    const accountLimit = await checkRateLimit({
      scope: "login-account",
      identifier: accountId,
      limit: ACCOUNT_FAILURE_LIMIT,
      windowSeconds: ACCOUNT_FAILURE_WINDOW_SECONDS,
    });
    if (!accountLimit.allowed) {
      return NextResponse.json(
        { error: "该账号登录尝试过多，请稍后再试" },
        {
          status: 429,
          headers: { "Retry-After": String(accountLimit.retryAfterSeconds) },
        },
      );
    }

    // Record failures (including unknown emails, to avoid enumeration and to
    // count stuffing against guessed addresses) before returning 401.
    async function rejectInvalidCredentials() {
      await recordRateLimitHit({
        scope: "login-account",
        identifier: accountId,
        windowSeconds: ACCOUNT_FAILURE_WINDOW_SECONDS,
      });
      return NextResponse.json(
        { error: "邮箱或密码不正确" },
        { status: 401 },
      );
    }

    const existingUser = await findUserByEmail(email);
    if (!existingUser) {
      return rejectInvalidCredentials();
    }

    const passwordMatches = await compare(password, existingUser.passwordHash);
    if (!passwordMatches) {
      return rejectInvalidCredentials();
    }

    // Banned accounts (封号) are rejected even with valid credentials, with
    // the ban reason spelled out.
    if (existingUser.banned) {
      const reason = existingUser.banReason?.trim();
      return NextResponse.json(
        {
          error: `你已被封禁${reason ? `：${reason}` : "（检测到注册/关联多个账号滥用平台资源）"}。如有疑问请联系管理员`,
        },
        { status: 403 },
      );
    }

    // Risk-control association: link this account to the login IP + device
    // fingerprint so the admin console can spot multi-account rings even when
    // the abuser rotates IPs over VPN.
    void recordAssociation(
      existingUser.id,
      getClientIpFromHeaders(request.headers),
    );
    const deviceFp = request.headers.get("x-device-fp") ?? "";
    if (deviceFp) {
      void recordDeviceAssociation(existingUser.id, deviceFp);
      const deviceFlags = (request.headers.get("x-device-flags") ?? "")
        .split(",")
        .map((flag) => flag.trim().toLowerCase())
        .filter(Boolean);
      if (deviceFlags.length > 0) {
        void recordDeviceFlags(deviceFp, deviceFlags);
      }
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
