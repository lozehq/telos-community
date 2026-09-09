import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { redeemCode } from "@/lib/redemption-store";
import { describeRecord } from "@/lib/redemption-defs";
import {
  enforceRateLimit,
  checkRateLimit,
  recordRateLimitHit,
  getClientIpFromHeaders,
} from "@/lib/rate-limit";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/redeem — 用户兑换兑换码。Body: { code: string }
 *
 * 防刷/防爆破:
 * - 每用户 10 次 / 10 分钟,每 IP 30 次 / 10 分钟(所有尝试都计数);
 * - 失败(码不存在/已兑过/已兑完等)额外计入失败预算:5 次失败锁定 30 分钟,
 *   成功兑换不计入 —— 随机码有 12 位熵,配合锁定爆破不可行。
 */
export async function POST(request: Request) {
  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const ip = getClientIpFromHeaders(request.headers);

  // 失败锁定优先检查:已锁定的用户直接拒,不再消耗尝试次数。
  const failBudget = await checkRateLimit({
    scope: "redeem-fail",
    identifier: currentUser.id,
    limit: 5,
    windowSeconds: 30 * 60,
  });
  if (!failBudget.allowed) {
    return NextResponse.json(
      {
        error: `兑换失败次数过多,已临时锁定,请 ${Math.ceil(
          failBudget.retryAfterSeconds / 60,
        )} 分钟后再试`,
      },
      { status: 429 },
    );
  }

  const [userLimit, ipLimit] = await Promise.all([
    enforceRateLimit({
      scope: "redeem",
      identifier: currentUser.id,
      limit: 10,
      windowSeconds: 600,
    }),
    enforceRateLimit({
      scope: "redeem-ip",
      identifier: ip,
      limit: 30,
      windowSeconds: 600,
    }),
  ]);
  if (!userLimit.allowed || !ipLimit.allowed) {
    const retry = Math.max(
      userLimit.retryAfterSeconds,
      ipLimit.retryAfterSeconds,
    );
    return NextResponse.json(
      { error: `操作太频繁,请 ${Math.ceil(retry / 60)} 分钟后再试` },
      { status: 429 },
    );
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const rawCode =
    typeof bodyResult.body.code === "string" ? bodyResult.body.code : "";
  if (!rawCode.trim()) {
    return NextResponse.json({ error: "请输入兑换码" }, { status: 400 });
  }

  try {
    const result = await redeemCode({
      userId: currentUser.id,
      email: currentUser.email,
      displayName: currentUser.displayName,
      rawCode,
      ip,
    });
    if (!result.ok) {
      // 失败计入锁定预算(成功不计,正常用户不受影响)。
      await recordRateLimitHit({
        scope: "redeem-fail",
        identifier: currentUser.id,
        windowSeconds: 30 * 60,
      });
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      record: result.record,
      summary: describeRecord(result.record),
      recharge:
        result.record.kind === "credits" &&
        result.record.creditCategory === "paid",
      message:
        result.record.kind === "credits" &&
        result.record.creditCategory === "paid"
          ? `充值成功，到账 ${result.record.credits ?? 0} 额度`
          : undefined,
    });
  } catch (error) {
    console.error("[api/redeem] POST failed", error);
    return NextResponse.json({ error: "兑换失败,请稍后重试" }, { status: 500 });
  }
}
