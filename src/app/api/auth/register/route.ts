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
import { verifyEmailCode } from "@/lib/email-code-store";
import {
  AUTOMATION_FLAG_SET,
  getDeviceAccountCount,
  recordAssociation,
  recordDeviceAssociation,
  recordDeviceFlags,
} from "@/lib/assoc-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

/** Max accounts one device fingerprint may register — stops VPN rotation. */
const DEVICE_REGISTER_LIMIT = 3;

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

    // Device-fingerprint velocity gate: IP rate limits alone are trivially
    // bypassed with a VPN, but one physical device may only register a few
    // accounts. Fail open when no fingerprint is provided (old clients).
    const deviceFp = request.headers.get("x-device-fp") ?? "";
    const deviceFlags = (request.headers.get("x-device-flags") ?? "")
      .split(",")
      .map((flag) => flag.trim().toLowerCase())
      .filter(Boolean);

    // Automation gate: scripted environments (Selenium/Puppeteer/Phantom) are
    // registration farms by definition — reject before any further work.
    if (deviceFlags.some((flag) => AUTOMATION_FLAG_SET.has(flag))) {
      return NextResponse.json(
        {
          error:
            "你已被封控：检测到自动化工具环境(Selenium/Puppeteer 等),注册被拒绝。如有疑问请联系管理员",
        },
        { status: 429 },
      );
    }

    if (deviceFp) {
      const deviceAccounts = await getDeviceAccountCount(deviceFp);
      if (deviceAccounts >= DEVICE_REGISTER_LIMIT) {
        return NextResponse.json(
          {
            error: `你已被封控：检测到该设备已注册 ${deviceAccounts} 个账号，超出允许范围，注册已被限制。如有疑问请联系管理员`,
          },
          { status: 429 },
        );
      }
    }

    const { displayName, email, password, code } = parsedBody.data;

    // 邮箱验证码校验(单用,验证通过即销毁;5 次错误自动失效)。
    // 必须先于"已注册"检查:只有邮箱本人能拿到有效验证码,把 409 挪到
    // 验证之后,攻击者就无法不经验证码直接探测注册邮箱(枚举)。
    const codeResult = await verifyEmailCode(email, code);
    if (!codeResult.ok) {
      return NextResponse.json({ error: codeResult.error }, { status: 400 });
    }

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
      // 注册流程已强制邮箱验证码,新账号直接标记已绑定。
      emailVerified: true,
    });
    // Risk-control association: the registration IP is the strongest signal
    // for registration-farming rings (刷注册), so always link it. The device
    // fingerprint links accounts even when they rotate IPs over VPN.
    void recordAssociation(
      createdUser.id,
      getClientIpFromHeaders(request.headers),
    );
    if (deviceFp) {
      void recordDeviceAssociation(createdUser.id, deviceFp);
      if (deviceFlags.length > 0) {
        void recordDeviceFlags(deviceFp, deviceFlags);
      }
    }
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
