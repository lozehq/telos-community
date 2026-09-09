import { randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { readJsonFile, writeJsonFile } from "@/lib/json-store";
import { getRedis, isRedisConfigured } from "@/lib/redis";
import {
  getAccountPlanAssignment,
  getMemberPlanDef,
  type MemberPlan,
} from "@/lib/member-plan-store";

export type UserRole = "member" | "admin";

export type CommunityUserRecord = {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isEarlyMember: boolean;
  role: UserRole;
  /** Account ban (封号): blocks login, session resolution, and API keys. */
  banned?: boolean;
  bannedAt?: string;
  banReason?: string;
  /**
   * 邮箱已验证(真实收过验证码)。2026-08 起注册强制验证码,此前注册的
   * 老账号为 undefined/false,需在站内横幅完成绑定后才能用完整功能。
   */
  emailVerified?: boolean;
  /**
   * 付费账号标记(后台手动设置):与管理员一样豁免速度类限制
   * (频率限制 / IP 封禁 / 邮箱门禁),但额度照常预扣/结算,封号依然生效。
   */
  paid?: boolean;
  createdAt: string;
  updatedAt: string;
};

type UserDatabaseFile = {
  users: CommunityUserRecord[];
};

const USERS_FILE_NAME = "users.json";
const USERS_REDIS_KEY = "telos:db:users";
const EMPTY_USERS_DATABASE: UserDatabaseFile = { users: [] };

function parseAdminEmailAllowlist(): Set<string> {
  const rawValue = process.env.ADMIN_EMAILS ?? "";
  return new Set(
    rawValue
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isAdminEmail(email: string): boolean {
  return parseAdminEmailAllowlist().has(normalizeEmail(email));
}

function resolveUserRole(
  email: string,
  explicitRole?: UserRole | null,
): UserRole {
  if (explicitRole === "admin" || isAdminEmail(email)) {
    return "admin";
  }
  return "member";
}

function normalizeUserRecord(
  user: CommunityUserRecord & { role?: UserRole },
): CommunityUserRecord {
  return {
    ...user,
    role: resolveUserRole(user.email, user.role),
  };
}

/**
 * Read the user database. When a durable Redis backend is configured it is the
 * primary store (survives Serverless cold starts and syncs across instances);
 * the JSON file is only a fallback for local dev without Redis.
 */
async function readUsersDatabase(): Promise<UserDatabaseFile> {
  if (isRedisConfigured) {
    try {
      const stored = await getRedis().get<UserDatabaseFile>(USERS_REDIS_KEY);
      if (stored && Array.isArray(stored.users)) {
        return {
          users: stored.users.map((user) =>
            normalizeUserRecord(user as CommunityUserRecord),
          ),
        };
      }
      // First boot with Redis but no data yet: try to migrate the JSON file.
      const legacy = await readJsonFile<UserDatabaseFile>(
        USERS_FILE_NAME,
        EMPTY_USERS_DATABASE,
      );
      if (Array.isArray(legacy.users) && legacy.users.length > 0) {
        const migrated = {
          users: legacy.users.map((user) =>
            normalizeUserRecord(user as CommunityUserRecord),
          ),
        };
        await getRedis().set(USERS_REDIS_KEY, migrated);
        return migrated;
      }
      return EMPTY_USERS_DATABASE;
    } catch (error) {
      console.warn("[user-store] Redis read failed, falling back to JSON", error);
    }
  }
  const database = await readJsonFile<UserDatabaseFile>(
    USERS_FILE_NAME,
    EMPTY_USERS_DATABASE,
  );
  return {
    users: Array.isArray(database.users)
      ? database.users.map((user) =>
          normalizeUserRecord(user as CommunityUserRecord),
        )
      : [],
  };
}

/**
 * Persist the user database. Writes go to Redis when configured (durable,
 * shared across instances) and always mirror to the JSON file so local dev
 * stays inspectable and a Redis outage has a recent snapshot to fall back to.
 */
async function writeUsersDatabase(database: UserDatabaseFile): Promise<void> {
  if (isRedisConfigured) {
    try {
      await getRedis().set(USERS_REDIS_KEY, database);
    } catch (error) {
      console.warn("[user-store] Redis write failed, JSON mirror only", error);
    }
  }
  await writeJsonFile(USERS_FILE_NAME, database);
}

export async function getFounderRankByUserId(
  userId: string,
): Promise<number | null> {
  const earlyMembers = await listEarlyMembers();
  const rankIndex = earlyMembers.findIndex((member) => member.id === userId);
  if (rankIndex < 0) {
    return null;
  }
  return rankIndex + 1;
}

export async function getFounderRanksByUserIds(
  userIds: string[],
): Promise<Map<string, number>> {
  const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
  const earlyMembers = await listEarlyMembers();
  const ranksByUserId = new Map<string, number>();

  earlyMembers.forEach((member, index) => {
    if (uniqueUserIds.includes(member.id)) {
      ranksByUserId.set(member.id, index + 1);
    }
  });

  return ranksByUserId;
}

export { formatFounderBadgeTitle } from "@/lib/founder-badge";

export async function findUserByEmail(
  email: string,
): Promise<CommunityUserRecord | null> {
  const normalizedEmail = normalizeEmail(email);
  const database = await readUsersDatabase();
  return (
    database.users.find((user) => user.email === normalizedEmail) ?? null
  );
}

export async function findUserById(
  userId: string,
): Promise<CommunityUserRecord | null> {
  const database = await readUsersDatabase();
  return database.users.find((user) => user.id === userId) ?? null;
}

/**
 * Whether a user id resolves to an admin, by stored role OR the email
 * allowlist. Single source of truth for admin checks that only have a user id
 * (relay rate-limit exemption, quota grants). Returns false for unknown ids.
 */
export async function isAdminUserById(userId: string): Promise<boolean> {
  const user = await findUserById(userId);
  if (!user) return false;
  return user.role === "admin" || isAdminEmail(user.email);
}

export async function createUser(input: {
  email: string;
  displayName: string;
  passwordHash: string;
  isEarlyMember: boolean;
  role?: UserRole;
  /** 注册时已通过邮箱验证码校验的传 true。 */
  emailVerified?: boolean;
}): Promise<CommunityUserRecord> {
  const database = await readUsersDatabase();
  const normalizedEmail = normalizeEmail(input.email);
  const existingUser = database.users.find(
    (user) => user.email === normalizedEmail,
  );
  if (existingUser) {
    throw new Error("EMAIL_ALREADY_EXISTS");
  }

  const currentTimestamp = new Date().toISOString();
  const newUser: CommunityUserRecord = {
    id: randomUUID(),
    email: normalizedEmail,
    displayName: input.displayName.trim(),
    passwordHash: input.passwordHash,
    isEarlyMember: input.isEarlyMember,
    role: resolveUserRole(normalizedEmail, input.role),
    emailVerified: input.emailVerified === true,
    createdAt: currentTimestamp,
    updatedAt: currentTimestamp,
  };

  database.users.push(newUser);
  await writeUsersDatabase(database);
  return newUser;
}

export type PublicUserProfile = {
  id: string;
  email: string;
  displayName: string;
  isEarlyMember: boolean;
  role: UserRole;
  isAdmin: boolean;
  founderRank: number | null;
  /** 邮箱是否已通过验证码绑定(老账号为 false,前端据此弹绑定横幅)。 */
  emailVerified: boolean;
  memberPlan?: MemberPlan;
  /** 会员有效期剩余天数:null = 永久或未分配;0 = 已过期 */
  memberPlanDaysRemaining?: number | null;
  memberPlanExpired?: boolean;
  createdAt: string;
};

export type PublicMemberProfile = {
  id: string;
  displayName: string;
  isEarlyMember: boolean;
  founderRank: number | null;
  createdAt: string;
};

export type AdminUserListItem = {
  id: string;
  email: string;
  displayName: string;
  isEarlyMember: boolean;
  role: UserRole;
  founderRank: number | null;
  /** Account ban state (封号), for admin tables. */
  banned: boolean;
  /** Why the account was banned (empty when not banned). */
  banReason: string;
  /** 付费账号标记(豁免速度类限制,额度照扣)。 */
  paid: boolean;
  createdAt: string;
};

export function toPublicUserProfile(
  user: CommunityUserRecord,
  founderRank: number | null = null,
): PublicUserProfile {
  const role = resolveUserRole(user.email, user.role);
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    isEarlyMember: user.isEarlyMember,
    role,
    isAdmin: role === "admin",
    founderRank: user.isEarlyMember ? founderRank : null,
    emailVerified: Boolean(user.emailVerified),
    createdAt: user.createdAt,
  };
}

/** 邮箱验证码校验通过后调用:把账号标记为已绑定邮箱。 */
export async function markEmailVerified(
  userId: string,
): Promise<CommunityUserRecord | null> {
  const database = await readUsersDatabase();
  const userIndex = database.users.findIndex((user) => user.id === userId);
  if (userIndex < 0) {
    return null;
  }
  const updatedUser: CommunityUserRecord = {
    ...database.users[userIndex],
    emailVerified: true,
    updatedAt: new Date().toISOString(),
  };
  database.users[userIndex] = updatedUser;
  await writeUsersDatabase(database);
  return updatedUser;
}

/**
 * Attach the account's current membership plan to a public profile. Used by
 * session resolution so the frontend can render the member badge without an
 * extra round-trip.
 */
export async function attachMemberPlanToProfile(
  profile: PublicUserProfile,
): Promise<PublicUserProfile> {
  const assignment = await getAccountPlanAssignment(profile.id);
  return {
    ...profile,
    memberPlan: getMemberPlanDef(assignment.planId),
    memberPlanDaysRemaining: assignment.daysRemaining,
    memberPlanExpired: assignment.expired,
  };
}

export function toPublicMemberProfile(
  user: CommunityUserRecord,
  founderRank: number | null = null,
): PublicMemberProfile {
  return {
    id: user.id,
    displayName: user.displayName,
    isEarlyMember: user.isEarlyMember,
    founderRank: user.isEarlyMember ? founderRank : null,
    createdAt: user.createdAt,
  };
}

export function getDisplayNameInitial(displayName: string): string {
  const trimmedName = displayName.trim();
  if (!trimmedName) {
    return "?";
  }
  return Array.from(trimmedName)[0] ?? "?";
}

export async function listUsers(): Promise<CommunityUserRecord[]> {
  const database = await readUsersDatabase();
  return [...database.users].sort(
    (leftUser, rightUser) =>
      new Date(leftUser.createdAt).getTime() -
      new Date(rightUser.createdAt).getTime(),
  );
}

export async function listUsersForAdmin(): Promise<AdminUserListItem[]> {
  const users = await listUsers();
  const earlyMembers = users.filter((user) => user.isEarlyMember);
  const rankByUserId = new Map<string, number>();
  earlyMembers.forEach((member, index) => {
    rankByUserId.set(member.id, index + 1);
  });

  return [...users]
    .sort(
      (leftUser, rightUser) =>
        new Date(rightUser.createdAt).getTime() -
        new Date(leftUser.createdAt).getTime(),
    )
    .map((user) => {
      const role = resolveUserRole(user.email, user.role);
      return {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        isEarlyMember: user.isEarlyMember,
        role,
        founderRank: user.isEarlyMember
          ? (rankByUserId.get(user.id) ?? null)
          : null,
        banned: Boolean(user.banned),
        banReason: user.banReason ?? "",
        paid: Boolean(user.paid),
        createdAt: user.createdAt,
      };
    });
}

export async function listEarlyMembers(options?: {
  limit?: number;
}): Promise<PublicMemberProfile[]> {
  const users = await listUsers();
  let earlyMembers = users
    .filter((user) => user.isEarlyMember)
    .map((user, index) => toPublicMemberProfile(user, index + 1));

  if (typeof options?.limit === "number" && options.limit > 0) {
    earlyMembers = earlyMembers.slice(0, options.limit);
  }

  return earlyMembers;
}

export async function countUsers(): Promise<number> {
  const database = await readUsersDatabase();
  return database.users.length;
}

export async function countEarlyMembers(): Promise<number> {
  const database = await readUsersDatabase();
  return database.users.filter((user) => user.isEarlyMember).length;
}

export async function countUsersCreatedSince(sinceDate: Date): Promise<number> {
  const database = await readUsersDatabase();
  const sinceTimestamp = sinceDate.getTime();
  return database.users.filter(
    (user) => new Date(user.createdAt).getTime() >= sinceTimestamp,
  ).length;
}

export async function findUsersByIds(
  userIds: string[],
): Promise<Map<string, CommunityUserRecord>> {
  const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
  const database = await readUsersDatabase();
  const usersById = new Map<string, CommunityUserRecord>();

  for (const user of database.users) {
    if (uniqueUserIds.includes(user.id)) {
      usersById.set(user.id, user);
    }
  }

  return usersById;
}

export async function setUserRole(
  userId: string,
  role: UserRole,
): Promise<CommunityUserRecord | null> {
  const database = await readUsersDatabase();
  const userIndex = database.users.findIndex((user) => user.id === userId);
  if (userIndex < 0) {
    return null;
  }
  const existingUser = database.users[userIndex];
  const updatedUser: CommunityUserRecord = {
    ...existingUser,
    role,
    updatedAt: new Date().toISOString(),
  };
  database.users[userIndex] = updatedUser;
  await writeUsersDatabase(database);
  return updatedUser;
}

/**
 * Ban or unban an account (封号/解封). A banned user cannot log in, their
 * existing sessions stop resolving (getCurrentUser returns null), and their
 * API keys are rejected by the relay gate. Admins can never be banned.
 */
export async function setUserBanned(
  userId: string,
  banned: boolean,
  reason?: string,
): Promise<CommunityUserRecord | null> {
  const database = await readUsersDatabase();
  const userIndex = database.users.findIndex((user) => user.id === userId);
  if (userIndex < 0) {
    return null;
  }
  const existingUser = database.users[userIndex];
  if (banned && resolveUserRole(existingUser.email, existingUser.role) === "admin") {
    // Guard rail: banning an admin would lock out operations.
    return null;
  }
  const updatedUser: CommunityUserRecord = {
    ...existingUser,
    banned,
    bannedAt: banned ? new Date().toISOString() : undefined,
    banReason: banned ? (reason?.trim() ?? "") : undefined,
    updatedAt: new Date().toISOString(),
  };
  database.users[userIndex] = updatedUser;
  await writeUsersDatabase(database);
  return updatedUser;
}

/**
 * Mark/unmark an account as paid (付费账号). Paid accounts skip the relay's
 * speed-type gates (rate limit, IP ban, email-verification gate) exactly like
 * admins, but quota holds/settlement still apply and account bans still win.
 */
export async function setUserPaid(
  userId: string,
  paid: boolean,
): Promise<CommunityUserRecord | null> {
  const database = await readUsersDatabase();
  const userIndex = database.users.findIndex((user) => user.id === userId);
  if (userIndex < 0) {
    return null;
  }
  const updatedUser: CommunityUserRecord = {
    ...database.users[userIndex],
    paid,
    updatedAt: new Date().toISOString(),
  };
  database.users[userIndex] = updatedUser;
  await writeUsersDatabase(database);
  return updatedUser;
}

/** Cheap ban check for the relay hot path. Unknown users are not banned. */
export async function isUserBannedById(userId: string): Promise<boolean> {
  const user = await findUserById(userId);
  return Boolean(user?.banned);
}

/**
 * Admin-initiated password reset (账号中心): generates a random 10-char
 * password, stores its bcrypt hash, and returns the plaintext ONCE so the
 * admin can hand it to the user. Returns null for unknown users.
 */
export async function adminResetPassword(
  userId: string,
): Promise<string | null> {
  const database = await readUsersDatabase();
  const userIndex = database.users.findIndex((user) => user.id === userId);
  if (userIndex < 0) {
    return null;
  }
  const newPassword = randomBytes(9).toString("base64url").slice(0, 10);
  const updatedUser: CommunityUserRecord = {
    ...database.users[userIndex],
    passwordHash: await hash(newPassword, 10),
    updatedAt: new Date().toISOString(),
  };
  database.users[userIndex] = updatedUser;
  await writeUsersDatabase(database);
  return newPassword;
}
