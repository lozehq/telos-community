import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getRedis } from "@/lib/redis";

/**
 * API key lifecycle. The plaintext key is shown ONCE at creation; only its
 * SHA-256 hash is persisted. Lookups during proxying hash the incoming key and
 * read `apikey:<hash>`.
 *
 * - `apikey:<sha256(key)>` -> { keyId, userId }
 * - `keymeta:<keyId>`      -> ApiKeyRecord (no secret)
 * - `user:keys:<userId>`   -> Set(keyId)
 */

const KEY_PREFIX = "sk-telos-";

const hashLookupKey = (hash: string) => `apikey:${hash}`;
const metaKey = (keyId: string) => `keymeta:${keyId}`;
const userKeysKey = (userId: string) => `user:keys:${userId}`;

export type ApiKeyRecord = {
  keyId: string;
  userId: string;
  name: string;
  prefix: string; // e.g. "sk-telos-a1b2" for display
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
};

export type ApiKeyLookup = {
  keyId: string;
  userId: string;
  keyPrefix: string;
};

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

function generateRawKey(): string {
  return KEY_PREFIX + randomBytes(24).toString("hex");
}

/**
 * Create a new key for a user. Returns the plaintext key ONCE (never stored).
 */
export async function createApiKey(
  userId: string,
  name: string,
): Promise<{ record: ApiKeyRecord; plaintextKey: string }> {
  const redis = getRedis();
  const rawKey = generateRawKey();
  const hash = hashApiKey(rawKey);
  const keyId = randomUUID();
  const prefix = rawKey.slice(0, KEY_PREFIX.length + 4);

  const record: ApiKeyRecord = {
    keyId,
    userId,
    name: name.trim() || "默认密钥",
    prefix,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revoked: false,
  };

  await redis.set(
    hashLookupKey(hash),
    { keyId, userId, keyPrefix: prefix } satisfies ApiKeyLookup,
  );
  await redis.set(metaKey(keyId), record);
  await redis.sadd(userKeysKey(userId), keyId);
  // Store hash on the record's side channel so revoke can remove the lookup.
  await redis.set(`keyhash:${keyId}`, hash);

  return { record, plaintextKey: rawKey };
}

export async function listUserApiKeys(
  userId: string,
): Promise<ApiKeyRecord[]> {
  const redis = getRedis();
  const keyIds = await redis.smembers(userKeysKey(userId));
  if (keyIds.length === 0) return [];
  const records = await Promise.all(
    keyIds.map((keyId) => redis.get<ApiKeyRecord>(metaKey(keyId))),
  );
  return records
    .filter((record): record is ApiKeyRecord => Boolean(record))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

/**
 * Resolve an incoming plaintext key to its owner. Returns null if unknown or
 * revoked. Best-effort updates `lastUsedAt`.
 */
export async function resolveApiKey(
  rawKey: string,
): Promise<ApiKeyLookup | null> {
  const redis = getRedis();
  const hash = hashApiKey(rawKey);
  const lookup = await redis.get<ApiKeyLookup>(hashLookupKey(hash));
  if (!lookup) return null;

  const record = await redis.get<ApiKeyRecord>(metaKey(lookup.keyId));
  if (!record || record.revoked) return null;

  // Fire-and-forget lastUsedAt bump.
  redis
    .set(metaKey(lookup.keyId), { ...record, lastUsedAt: new Date().toISOString() })
    .catch(() => {});

  // Prefer the display prefix from the meta record; the lookup blob written by
  // older versions may not carry it.
  return {
    keyId: lookup.keyId,
    userId: lookup.userId,
    keyPrefix: record.prefix ?? lookup.keyPrefix ?? "",
  };
}

/**
 * Revoke a key (only if it belongs to the requesting user). Removes the hash
 * lookup so it can no longer authenticate, and marks meta as revoked.
 */
export async function revokeApiKey(
  userId: string,
  keyId: string,
): Promise<boolean> {
  const redis = getRedis();
  const record = await redis.get<ApiKeyRecord>(metaKey(keyId));
  if (!record || record.userId !== userId) return false;

  const hash = await redis.get<string>(`keyhash:${keyId}`);
  if (hash) {
    await redis.del(hashLookupKey(hash));
  }
  await redis.set(metaKey(keyId), { ...record, revoked: true });
  await redis.srem(userKeysKey(userId), keyId);
  await redis.del(`keyhash:${keyId}`);
  return true;
}
