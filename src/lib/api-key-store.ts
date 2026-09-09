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

/**
 * 每密钥的模型访问规则。缺省（undefined）= 不限制，全部模型可用。
 * - mode "allow"：仅 models 内的模型可用；
 * - mode "deny": models 内的模型不可用，其余可用。
 */
export type ModelAccess = { mode: "allow" | "deny"; models: string[] };

export type ApiKeyRecord = {
  keyId: string;
  userId: string;
  name: string;
  prefix: string; // e.g. "sk-telos-a1b2" for display
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
  /** 模型访问限制；缺省 = 全部可用。 */
  modelAccess?: ModelAccess;
};

export type ApiKeyLookup = {
  keyId: string;
  userId: string;
  keyPrefix: string;
  /** 该密钥的模型访问限制（转发时用于校验）。 */
  modelAccess?: ModelAccess;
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
  modelAccess?: ModelAccess | null,
): Promise<{ record: ApiKeyRecord; plaintextKey: string }> {
  const redis = getRedis();
  const rawKey = generateRawKey();
  const hash = hashApiKey(rawKey);
  const keyId = randomUUID();
  const prefix = rawKey.slice(0, KEY_PREFIX.length + 4);
  const normalizedAccess = normalizeModelAccess(modelAccess);

  const record: ApiKeyRecord = {
    keyId,
    userId,
    name: name.trim() || "默认密钥",
    prefix,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revoked: false,
    ...(normalizedAccess ? { modelAccess: normalizedAccess } : {}),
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
    modelAccess: record.modelAccess,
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

/** 归一化并校验模型访问规则；非法或空 models 返回 null（= 不限制）。 */
export function normalizeModelAccess(raw: unknown): ModelAccess | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { mode?: unknown; models?: unknown };
  if (!Array.isArray(obj.models)) return null;
  const models = [
    ...new Set(
      obj.models.filter(
        (m): m is string => typeof m === "string" && m.length > 0,
      ),
    ),
  ];
  if (models.length === 0) return null;
  return { mode: obj.mode === "deny" ? "deny" : "allow", models };
}

/**
 * 设置某密钥的模型访问限制（仅限本人的密钥）。传 null 清除限制（恢复全部可用）。
 */
export async function setApiKeyModelAccess(
  userId: string,
  keyId: string,
  modelAccess: ModelAccess | null,
): Promise<boolean> {
  const redis = getRedis();
  const record = await redis.get<ApiKeyRecord>(metaKey(keyId));
  if (!record || record.userId !== userId || record.revoked) return false;
  const normalized = normalizeModelAccess(modelAccess);
  const next: ApiKeyRecord = { ...record };
  if (normalized) {
    next.modelAccess = normalized;
  } else {
    delete next.modelAccess;
  }
  await redis.set(metaKey(keyId), next);
  return true;
}

/** 判断某密钥是否可用某模型（canonical id）。缺省规则 = 全部可用。 */
export function isModelAllowedByKey(
  access: ModelAccess | undefined | null,
  modelId: string,
): boolean {
  if (!access || !Array.isArray(access.models) || access.models.length === 0) {
    return true;
  }
  const inList = access.models.includes(modelId);
  return access.mode === "deny" ? !inList : inList;
}
