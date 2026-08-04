import { randomUUID } from "node:crypto";
import { promises as fileSystem } from "node:fs";
import path from "node:path";

export type CommunityUserRecord = {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  isEarlyMember: boolean;
  createdAt: string;
  updatedAt: string;
};

type UserDatabaseFile = {
  users: CommunityUserRecord[];
};

const dataDirectoryPath = path.join(process.cwd(), "data");
const usersDatabaseFilePath = path.join(dataDirectoryPath, "users.json");

async function ensureUsersDatabaseFile(): Promise<void> {
  await fileSystem.mkdir(dataDirectoryPath, { recursive: true });
  try {
    await fileSystem.access(usersDatabaseFilePath);
  } catch {
    const emptyDatabase: UserDatabaseFile = { users: [] };
    await fileSystem.writeFile(
      usersDatabaseFilePath,
      JSON.stringify(emptyDatabase, null, 2),
      "utf8",
    );
  }
}

async function readUsersDatabase(): Promise<UserDatabaseFile> {
  await ensureUsersDatabaseFile();
  const fileContents = await fileSystem.readFile(usersDatabaseFilePath, "utf8");
  return JSON.parse(fileContents) as UserDatabaseFile;
}

async function writeUsersDatabase(database: UserDatabaseFile): Promise<void> {
  await ensureUsersDatabaseFile();
  await fileSystem.writeFile(
    usersDatabaseFilePath,
    JSON.stringify(database, null, 2),
    "utf8",
  );
}

/**
 * Founder rank is 1-based by registration time among early members.
 * Rank 1 = first early member, 2 = second, etc.
 */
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

/**
 * Map of early-member user id → 1-based founder rank.
 */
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

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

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

export async function createUser(input: {
  email: string;
  displayName: string;
  passwordHash: string;
  isEarlyMember: boolean;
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
  /** 1-based founder rank among early members; null if not early member */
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

export function toPublicUserProfile(
  user: CommunityUserRecord,
  founderRank: number | null = null,
): PublicUserProfile {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    isEarlyMember: user.isEarlyMember,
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
