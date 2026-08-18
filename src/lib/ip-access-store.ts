import { getRedis } from "@/lib/redis";

/**
 * IP access control for the API relay: per-IP ban (and optional per-key ban).
 *
 * Storage (Redis):
 * - `ipban:global`            SET of globally banned IPs (blocked on every key)
 * - `ipban:key:<keyId>`       SET of IPs banned only for that key
 * - `ipban:meta:<ip>`         { reason, bannedAt, by } for the admin audit view
 *
 * A request is rejected when its IP is in the global set OR in the specific
 * key's set. Checks are best-effort fail-open on store outage so a Redis blip
 * does not take down the relay (bans are a control plane, not a hard dep).
 */

const GLOBAL_BAN_SET = "ipban:global";
const keyBanSet = (keyId: string) => `ipban:key:${keyId}`;
const banMeta = (ip: string) => `ipban:meta:${ip}`;

export type IpBanMeta = {
  reason: string;
  bannedAt: number;
  by: string;
};

/** Ban an IP globally (all keys) or for one key. */
export async function banIp(options: {
  ip: string;
  keyId?: string;
  reason?: string;
  by?: string;
}): Promise<void> {
  const redis = getRedis();
  const ip = options.ip.trim();
  if (!ip) return;
  const target = options.keyId ? keyBanSet(options.keyId) : GLOBAL_BAN_SET;
  await redis.sadd(target, ip);
  await redis.set(banMeta(ip), {
    reason: options.reason?.trim() || "",
    bannedAt: Date.now(),
    by: options.by ?? "admin",
  } satisfies IpBanMeta);
}

/** Lift a ban (global or per-key). */
export async function unbanIp(options: {
  ip: string;
  keyId?: string;
}): Promise<void> {
  const redis = getRedis();
  const ip = options.ip.trim();
  if (!ip) return;
  const target = options.keyId ? keyBanSet(options.keyId) : GLOBAL_BAN_SET;
  await redis.srem(target, ip);
}

/** True if the IP is banned globally or for the given key. */
export async function isIpBanned(ip: string, keyId?: string): Promise<boolean> {
  const redis = getRedis();
  const value = ip.trim();
  if (!value || value === "unknown") return false;
  try {
    const global = await redis.smembers(GLOBAL_BAN_SET);
    if (global.includes(value)) return true;
    if (keyId) {
      const perKey = await redis.smembers(keyBanSet(keyId));
      if (perKey.includes(value)) return true;
    }
    return false;
  } catch {
    // Fail open: never block the relay because the ban store is unreachable.
    return false;
  }
}

export type BannedIpRow = {
  ip: string;
  scope: "global" | "key";
  keyId?: string;
  reason: string;
  bannedAt: number | null;
};

/** List all banned IPs (global + every per-key set), for the admin view. */
export async function listBannedIps(keyIds: string[]): Promise<BannedIpRow[]> {
  const redis = getRedis();
  const rows: BannedIpRow[] = [];

  const globalIps = await redis.smembers(GLOBAL_BAN_SET);
  for (const ip of globalIps) {
    const meta = await redis.get<IpBanMeta>(banMeta(ip));
    rows.push({
      ip,
      scope: "global",
      reason: meta?.reason ?? "",
      bannedAt: typeof meta?.bannedAt === "number" ? meta.bannedAt : null,
    });
  }

  for (const keyId of keyIds) {
    const ips = await redis.smembers(keyBanSet(keyId));
    for (const ip of ips) {
      const meta = await redis.get<IpBanMeta>(banMeta(ip));
      rows.push({
        ip,
        scope: "key",
        keyId,
        reason: meta?.reason ?? "",
        bannedAt: typeof meta?.bannedAt === "number" ? meta.bannedAt : null,
      });
    }
  }

  return rows.sort((a, b) => (b.bannedAt ?? 0) - (a.bannedAt ?? 0));
}
