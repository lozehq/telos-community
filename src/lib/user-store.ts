import { randomUUID } from "node:crypto";
import { readJsonFile, writeJsonFile } from "@/lib/json-store";
import { getRedis, isRedisConfigured } from "@/lib/redis";

export type UserRole = "member" | "admin";

export type CommunityUserRecord = {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isEarlyMember: boolean;
  role: UserRole;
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
    createdAt: user.createdAt,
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
