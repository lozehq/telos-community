import { resolveApiKey, isModelAllowedByKey } from "@/lib/api-key-store";
import { getModelConfig } from "@/lib/api-config-store";
import {
  reserveCredits,
  getQuota,
  getPaidQuota,
  reservePaidCredits,
} from "@/lib/quota-store";
import { estimateMaxCost } from "@/lib/pricing";
import { enforceRateLimit } from "@/lib/rate-limit";
import { findUserById, isAdminEmail } from "@/lib/user-store";
import { isIpBanned } from "@/lib/ip-access-store";
import { extractClientIp } from "@/lib/api-audit-store";
import { getPlanRemainingAllowance } from "@/lib/member-plan-store";
import { getEffectiveRate } from "@/lib/usage-rate-store";
import { isUnlimitedActive } from "@/lib/unlimited-store";
import type { ModelConfig } from "@/data/api-models";

/**
 * Shared gate for the public proxy endpoints (/api/v1/*).
 * Extracts the sk-telos key from either `x-api-key` (Anthropic) or
 * `Authorization: Bearer` (OpenAI), validates it, applies a per-user rate
 * limit, resolves the requested model, and PRE-AUTHORIZES (holds) the request's
 * estimated max cost. The held amount is returned so the proxy can reconcile it
 * against the real usage once the response completes.
 */

export type ApiAuthSuccess = {
  ok: true;
  userId: string;
  keyId: string;
  keyPrefix: string;
  model: ModelConfig;
  reservedCredits: number;
  /** 付费桶预扣额(结算时回冲)。付费优先扣,故通常先于免费桶。 */
  reservedPaid: number;
  /** Effective usage-rate multiplier for this call (key rate wins over account). */
  usageRate: number;
};

export type ApiAuthFailure = {
  ok: false;
  status: number;
  message: string;
  retryAfterSeconds?: number;
};

/** Max relay calls per user per minute before a 429 is returned. */
const RELAY_RATE_LIMIT_PER_MINUTE = 120;

export function extractBearerKey(headers: Headers): string | null {
  const xApiKey = headers.get("x-api-key");
  if (xApiKey && xApiKey.trim()) return xApiKey.trim();

  const auth = headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

export async function authenticateApiRequest(
  headers: Headers,
  modelId: string | undefined,
  body: Record<string, unknown>,
): Promise<ApiAuthSuccess | ApiAuthFailure> {
  const rawKey = extractBearerKey(headers);
  if (!rawKey) {
    return {
      ok: false,
      status: 401,
      message: "缺少 API 密钥（x-api-key 或 Authorization: Bearer）",
    };
  }

  const lookup = await resolveApiKey(rawKey);
  if (!lookup) {
    return { ok: false, status: 401, message: "API 密钥无效或已吊销" };
  }

  // 账号查询前置:管理员/付费账号豁免 IP 封禁/频率限制等速度类门禁,需要先知道角色。
  // Account ban (封号): every key owned by a banned account is dead, even if
  // the key itself was never revoked. 封号是唯一的总开关,管理员也不豁免。
  const keyOwner = await findUserById(lookup.userId);
  if (keyOwner?.banned) {
    // Tell the caller exactly why — a vague "banned" message just generates
    // support tickets; abusers should see the abuse they committed.
    const reason = keyOwner.banReason?.trim();
    return {
      ok: false,
      status: 403,
      message: `你已被封禁${reason ? `：${reason}` : "（检测到注册/关联多个账号滥用平台资源）"}。如有疑问请联系管理员`,
    };
  }

  // 管理员(运营/测试)豁免速度类限制:IP 封禁、邮箱门禁与频率限制;额度照常扣减。
  const callerIsAdmin = keyOwner
    ? keyOwner.role === "admin" || isAdminEmail(keyOwner.email)
    : false;
  // 付费账号(后台标记)与管理员同等豁免速度类限制 —— 只要有额度就不限速、不限并发。
  // 额度不豁免(预扣/结算照常),封号总开关依然生效。
  const bypassSpeedLimits = callerIsAdmin || Boolean(keyOwner?.paid);

  // IP access control: reject banned IPs (globally, or for this specific key).
  // 管理员/付费账号豁免:运营本机可能被关联风控误伤,且管理员本来就能在后台自助解封。
  const clientIp = extractClientIp(headers);
  if (!bypassSpeedLimits && (await isIpBanned(clientIp, lookup.keyId))) {
    return {
      ok: false,
      status: 403,
      message:
        "你已被封控：该 IP 因多账号关联滥用被限制访问。如有疑问请联系管理员",
    };
  }

  // 邮箱绑定门禁:邮箱验证码上线前的老账号,其存量密钥在补绑邮箱前一律
  // 拒绝转发 —— 一次性邮箱注册的羊毛号到这一步被清退。管理员/付费账号豁免。
  if (!bypassSpeedLimits && keyOwner && !keyOwner.emailVerified) {
    return {
      ok: false,
      status: 403,
      message:
        "账号尚未绑定邮箱：请登录 boyai.icu，在页面顶部横幅完成邮箱验证后，API 即可恢复使用",
    };
  }

  if (!bypassSpeedLimits) {
    // Fail closed: a store outage must not open an unlimited relay window,
    // which would allow unpaid usage and upstream cost overruns.
    const rateLimit = await enforceRateLimit({
      scope: "relay",
      identifier: lookup.userId,
      limit: RELAY_RATE_LIMIT_PER_MINUTE,
      windowSeconds: 60,
      failClosed: true,
    });
    if (!rateLimit.allowed) {
      return {
        ok: false,
        status: 429,
        message: `请求过于频繁，请 ${rateLimit.retryAfterSeconds}s 后重试`,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      };
    }
  }

  if (!modelId || typeof modelId !== "string") {
    return { ok: false, status: 400, message: "缺少 model 参数" };
  }

  const model = await getModelConfig(modelId);
  if (!model || !model.enabled) {
    return { ok: false, status: 404, message: `模型不可用：${modelId}` };
  }

  // Pre-authorize a conservative max cost, scaled by the effective usage-rate
  // multiplier (key-level rate wins over account-level). This bounds
  // single-request overspend and ensures a dropped/aborted stream is not free.
  // 每密钥模型访问限制：缺省不限制；超出允许/禁止名单则拒绝（按 canonical id 判定）。
  if (!isModelAllowedByKey(lookup.modelAccess, model.id)) {
    return {
      ok: false,
      status: 403,
      message: `该密钥无权使用模型 ${model.id}`,
    };
  }

  const usageRate = await getEffectiveRate({
    userId: lookup.userId,
    keyId: lookup.keyId,
  });
  const estimatedCost = estimateMaxCost(model, body) * usageRate;

  // 无限额度体验卡:生效期间直接放行,不做额度检查与预扣,结算时也不扣
  // 任何额度池(见 quota-store.settleReservation)。频率限制、IP/账号封禁
  // 等风控在前面已完成,不受体验卡影响。
  // 注意:管理员不豁免额度 —— 管理员调用正常消耗额度(仅豁免速度类限制)。
  if (await isUnlimitedActive(lookup.userId)) {
    return {
      ok: true,
      userId: lookup.userId,
      keyId: lookup.keyId,
      keyPrefix: lookup.keyPrefix,
      model,
      reservedCredits: 0,
      reservedPaid: 0,
      usageRate,
    };
  }

  // Waterfall billing: the FREE credit pool is consumed first, then the
  // account's membership-plan windows ("会员套餐"). Admit the call when the
  // COMBINED remaining (free + plan) covers the estimate, and hold only the
  // free-pool portion up-front — the overflow is charged to the plan at
  // settlement. (Plan windows are shared by every key the account owns.)
  const quota = await getQuota(lookup.userId);
  const freeRemaining = Math.max(0, quota.remainingCredits);
  const paid = await getPaidQuota(lookup.userId);
  const paidRemaining = Math.max(0, paid.paidRemainingCredits);
  const planRemaining = await getPlanRemainingAllowance(lookup.userId);

  if (paidRemaining + freeRemaining + planRemaining < estimatedCost) {
    return {
      ok: false,
      status: 402,
      message:
        freeRemaining > 0
          ? "免费额度不足以覆盖本次请求，且会员套餐周期额度已用完"
          : "免费额度已用完，且当前会员套餐周期额度不足，请联系管理员",
    };
  }

  // 付费优先:先在付费桶预扣,不足再在免费池预扣;套餐溢出部分结算时再计,不预扣。
  const holdOnPaid = Math.min(estimatedCost, paidRemaining);
  const holdOnFree = Math.min(estimatedCost - holdOnPaid, freeRemaining);
  const reservedPaid = await reservePaidCredits(lookup.userId, holdOnPaid);
  const reservation = await reserveCredits(lookup.userId, holdOnFree);

  return {
    ok: true,
    userId: lookup.userId,
    keyId: lookup.keyId,
    keyPrefix: lookup.keyPrefix,
    model,
    reservedCredits: reservation.reservedCredits,
    reservedPaid,
    usageRate,
  };
}
