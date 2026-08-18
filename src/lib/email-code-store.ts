import { randomInt } from "node:crypto";
import { getRedis } from "@/lib/redis";

/**
 * Email verification codes for registration.
 *
 *   email:code:<email>   JSON { code, attempts }   TTL 10 min
 *   email:cd:<email>     "1"                        TTL 60 s (resend cooldown)
 *
 * Security properties:
 * - 6-digit code, 10-minute expiry.
 * - Max 5 verify attempts per code (brute-force guard), then the code is
 *   destroyed and a new one must be requested.
 * - 60-second resend cooldown per email (plus IP rate limits in the route).
 * - Code is single-use: deleted on successful verification.
 */

const CODE_TTL_SECONDS = 600;
const COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 5;

const codeKey = (email: string) => `email:code:${email.trim().toLowerCase()}`;
const cooldownKey = (email: string) =>
  `email:cd:${email.trim().toLowerCase()}`;

type StoredCode = {
  code: string;
  attempts: number;
};

/** Generate + store a fresh code. Returns the plaintext code to email out. */
export async function createEmailCode(email: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const redis = getRedis();
  await redis.set(
    codeKey(email),
    JSON.stringify({ code, attempts: 0 } satisfies StoredCode),
    { ex: CODE_TTL_SECONDS },
  );
  return code;
}

/**
 * Try to start a resend cooldown. Returns true when the caller may send now;
 * false when a code was already sent within the last 60 s.
 */
export async function startSendCooldown(email: string): Promise<boolean> {
  const redis = getRedis();
  // SET NX semantics via a read-then-write race is not atomic; use a
  // best-effort check — the IP rate limit in the route is the hard guard,
  // this cooldown is a UX-level throttle.
  const existing = await redis.get<string>(cooldownKey(email));
  if (existing) return false;
  await redis.set(cooldownKey(email), "1", { ex: COOLDOWN_SECONDS });
  return true;
}

export type VerifyCodeResult =
  | { ok: true }
  | { ok: false; error: string };

/** Verify a code. Single-use: success destroys it; 5 bad attempts destroy it. */
export async function verifyEmailCode(
  email: string,
  code: string,
): Promise<VerifyCodeResult> {
  const redis = getRedis();
  const key = codeKey(email);
  const raw = await redis.get<string | StoredCode>(key);
  if (!raw) {
    return { ok: false, error: "验证码不存在或已过期，请重新获取" };
  }
  const stored: StoredCode =
    typeof raw === "string" ? (JSON.parse(raw) as StoredCode) : raw;

  if (stored.code !== code.trim()) {
    const attempts = (stored.attempts ?? 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await redis.del(key);
      return {
        ok: false,
        error: "错误次数过多，验证码已失效，请重新获取",
      };
    }
    // Preserve remaining TTL by rewriting with the same logical expiry window.
    await redis.set(key, JSON.stringify({ ...stored, attempts }), {
      ex: CODE_TTL_SECONDS,
      // NOTE: RedisLike.set has no KEEPTTL; a fresh 10-min window on each
      // wrong attempt is acceptable (attempts cap is the real guard).
    });
    return { ok: false, error: `验证码错误，还可尝试 ${MAX_ATTEMPTS - attempts} 次` };
  }

  await redis.del(key);
  return { ok: true };
}
