import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import type { PublicUserProfile, UserRole } from "@/lib/user-store";
import {
  attachMemberPlanToProfile,
  findUserById,
  getFounderRankByUserId,
  toPublicUserProfile,
} from "@/lib/user-store";

export const AUTH_COOKIE_NAME = "telos_session";

const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 14;

type SessionTokenPayload = {
  sub: string;
  email: string;
  displayName: string;
  isEarlyMember: boolean;
  role?: UserRole;
};

const MINIMUM_AUTH_SECRET_LENGTH = 32;
// Stable, clearly-insecure fallback used ONLY in non-production so local
// development works without any setup. Never reachable in production.
const DEVELOPMENT_AUTH_SECRET = "telos-dev-only-insecure-secret-do-not-use";

function getAuthSecretKey() {
  const secretValue = process.env.AUTH_SECRET;
  const isStrongEnough =
    typeof secretValue === "string" &&
    secretValue.length >= MINIMUM_AUTH_SECRET_LENGTH;

  if (!isStrongEnough) {
    // Fail closed in production: a missing/weak secret lets anyone forge a
    // session JWT (and thus impersonate an admin), so refuse to run instead.
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        `AUTH_SECRET 缺失或过短：生产环境必须设置至少 ${MINIMUM_AUTH_SECRET_LENGTH} 字符的强随机密钥`,
      );
    }
    return new TextEncoder().encode(DEVELOPMENT_AUTH_SECRET);
  }

  return new TextEncoder().encode(secretValue);
}

export function isWithinEarlyMemberWindow(referenceDate = new Date()): boolean {
  const cutoffValue = process.env.EARLY_MEMBER_CUTOFF;
  if (!cutoffValue) {
    return true;
  }
  const cutoffDate = new Date(cutoffValue);
  if (Number.isNaN(cutoffDate.getTime())) {
    return true;
  }
  return referenceDate.getTime() <= cutoffDate.getTime();
}

export async function createSessionToken(
  user: PublicUserProfile,
): Promise<string> {
  return new SignJWT({
    email: user.email,
    displayName: user.displayName,
    isEarlyMember: user.isEarlyMember,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DURATION_SECONDS}s`)
    .sign(getAuthSecretKey());
}

export async function verifySessionToken(
  token: string,
): Promise<SessionTokenPayload | null> {
  try {
    const verificationResult = await jwtVerify(token, getAuthSecretKey());
    const payload = verificationResult.payload;
    if (
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.displayName !== "string"
    ) {
      return null;
    }
    const roleValue = payload.role;
    const role: UserRole | undefined =
      roleValue === "admin" || roleValue === "member" ? roleValue : undefined;
    return {
      sub: payload.sub,
      email: payload.email,
      displayName: payload.displayName,
      isEarlyMember: Boolean(payload.isEarlyMember),
      role,
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  const isProduction = process.env.NODE_ENV === "production";
  cookieStore.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    // Only force Secure in production HTTPS; local http://localhost must stay false.
    secure: isProduction,
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  const isProduction = process.env.NODE_ENV === "production";
  cookieStore.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
    maxAge: 0,
  });
}

export async function getCurrentUser(): Promise<PublicUserProfile | null> {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(AUTH_COOKIE_NAME);
    if (!sessionCookie?.value) {
      return null;
    }

    const sessionPayload = await verifySessionToken(sessionCookie.value);
    if (!sessionPayload) {
      return null;
    }

    const userRecord = await findUserById(sessionPayload.sub);
    // Banned accounts (封号) lose session resolution immediately, so every
    // authenticated page/API treats them as logged out.
    if (!userRecord || userRecord.banned) {
      return null;
    }

    const founderRank = userRecord.isEarlyMember
      ? await getFounderRankByUserId(userRecord.id)
      : null;

    const profile = toPublicUserProfile(userRecord, founderRank);
    return attachMemberPlanToProfile(profile);
  } catch (error) {
    console.warn("[auth] getCurrentUser failed", error);
    return null;
  }
}

export async function requireAdminUser(): Promise<PublicUserProfile | null> {
  const currentUser = await getCurrentUser();
  if (!currentUser?.isAdmin) {
    return null;
  }
  return currentUser;
}
