import { getRedis } from "@/lib/redis";

/**
 * Account-association (风控关联) index: which accounts share which IPs.
 *
 * A userId is linked to an IP on registration, login, and every relayed API
 * call (via the audit hook). The admin risk console (`/admin/assoc`) reads
 * these sets to surface registration farming / multi-accounting rings and to
 * act on them (ban IP, ban account, cap quota).
 *
 * Redis layout:
 *   assoc:ips                 SET of every IP ever seen (index)
 *   assoc:ip:<ip>             SET of userIds seen on this IP
 *   assoc:user:<userId>       SET of IPs this account has used
 *   assoc:ipfirst:<ip>        first-seen timestamp (ms, written once)
 *   assoc:iplast:<ip>         last-seen timestamp (ms, overwritten)
 *   assoc:migrated            one-time backfill marker
 *
 * Leaf module: imports only the Redis layer so any store can hook it without
 * import cycles.
 */

const IP_INDEX_KEY = "assoc:ips";
const IP_USERS_KEY = (ip: string) => `assoc:ip:${ip}`;
const USER_IPS_KEY = (userId: string) => `assoc:user:${userId}`;
const IP_FIRST_KEY = (ip: string) => `assoc:ipfirst:${ip}`;
const IP_LAST_KEY = (ip: string) => `assoc:iplast:${ip}`;
const MIGRATED_KEY = "assoc:migrated";
// Per-(ip, userId) association-event counter: how many times THIS account was
// seen on THIS IP (register/login/API call). Drives edge-strength scoring —
// a one-off drive-by (1) is a weak link, repeated usage (>=5) is a real one.
const IP_USER_COUNT_KEY = (ip: string, userId: string) =>
  `assoc:ipuser:${ip}:${userId}`;
// Device-fingerprint links (survive VPN/IP rotation):
//   assoc:devs              SET of every device fingerprint seen (index)
//   assoc:dev:<fp>          SET of userIds on this device
//   assoc:userdev:<userId>  SET of device fingerprints this account used
const DEV_INDEX_KEY = "assoc:devs";
const DEV_USERS_KEY = (fp: string) => `assoc:dev:${fp}`;
const USER_DEVS_KEY = (userId: string) => `assoc:userdev:${userId}`;

function isUsableIp(ip: string): boolean {
  const value = ip.trim();
  return Boolean(value) && value !== "unknown";
}

/**
 * Link an account to an IP. Best-effort and idempotent (SET semantics), safe
 * to call on every register/login/API call. Never throws — association is an
 * audit-side concern and must not break the request it observes.
 */
export async function recordAssociation(
  userId: string,
  ip: string,
): Promise<void> {
  if (!userId || !isUsableIp(ip)) return;
  const redis = getRedis();
  const value = ip.trim();
  const now = Date.now();
  try {
    const isNewIp = await redis.sadd(IP_INDEX_KEY, value);
    await Promise.all([
      redis.sadd(IP_USERS_KEY(value), userId),
      redis.sadd(USER_IPS_KEY(userId), value),
      redis.set(IP_LAST_KEY(value), now),
      // First-seen is written only for a brand-new IP (sadd index result > 0).
      isNewIp > 0 ? redis.set(IP_FIRST_KEY(value), now) : Promise.resolve(),
      // Atomic per-pair strength counter (register/login/call events).
      redis.incr(IP_USER_COUNT_KEY(value, userId)),
    ]);
  } catch (error) {
    console.warn("[assoc] recordAssociation failed", error);
  }
}

/**
 * Per-account association-event counts for one IP: userId -> times seen on
 * this IP. Used to grade edge strength (weak one-off vs repeated real usage).
 */
export async function getIpUserCountMap(
  ip: string,
): Promise<Map<string, number>> {
  const redis = getRedis();
  const userIds = await redis.smembers(IP_USERS_KEY(ip));
  const entries = await Promise.all(
    userIds.map(async (userId) => {
      const count = await redis.get<number>(IP_USER_COUNT_KEY(ip, userId));
      return [
        userId,
        typeof count === "number" && Number.isFinite(count) ? count : 0,
      ] as const;
    }),
  );
  return new Map(entries);
}

/** Every IP ever associated with an account. */
export async function listAssociatedIps(): Promise<string[]> {
  const redis = getRedis();
  return redis.smembers(IP_INDEX_KEY);
}

/** Account ids seen on one IP. */
export async function getIpUserIds(ip: string): Promise<string[]> {
  const redis = getRedis();
  return redis.smembers(IP_USERS_KEY(ip));
}

/** IPs used by one account. */
export async function getUserIps(userId: string): Promise<string[]> {
  const redis = getRedis();
  return redis.smembers(USER_IPS_KEY(userId));
}

/** First/last seen timestamps for an IP. */
export async function getIpSeenRange(
  ip: string,
): Promise<{ firstSeen: number | null; lastSeen: number | null }> {
  const redis = getRedis();
  const [first, last] = await Promise.all([
    redis.get<number>(IP_FIRST_KEY(ip)),
    redis.get<number>(IP_LAST_KEY(ip)),
  ]);
  return {
    firstSeen: typeof first === "number" && Number.isFinite(first) ? first : null,
    lastSeen: typeof last === "number" && Number.isFinite(last) ? last : null,
  };
}

/** One-time backfill guard: true when historical audit data was replayed. */
export async function isAssocMigrated(): Promise<boolean> {
  const redis = getRedis();
  return Boolean(await redis.get<number>(MIGRATED_KEY));
}

export async function markAssocMigrated(): Promise<void> {
  const redis = getRedis();
  await redis.set(MIGRATED_KEY, Date.now());
}

/* ------------------------------------------------------------------------ */
/* 设备指纹关联(VPN 换 IP 也逃不掉)                                           */
/* ------------------------------------------------------------------------ */

/** Fingerprints are 64-char lowercase hex (SHA-256). */
function isValidFingerprint(fp: string): boolean {
  return /^[a-f0-9]{32,64}$/.test(fp);
}

/**
 * Link an account to a device fingerprint. Best-effort, never throws.
 */
export async function recordDeviceAssociation(
  userId: string,
  fingerprint: string,
): Promise<void> {
  const fp = fingerprint.trim().toLowerCase();
  if (!userId || !isValidFingerprint(fp)) return;
  const redis = getRedis();
  try {
    await Promise.all([
      redis.sadd(DEV_INDEX_KEY, fp),
      redis.sadd(DEV_USERS_KEY(fp), userId),
      redis.sadd(USER_DEVS_KEY(userId), fp),
    ]);
  } catch (error) {
    console.warn("[assoc] recordDeviceAssociation failed", error);
  }
}

/** Every device fingerprint ever seen. */
export async function listAssociatedDevices(): Promise<string[]> {
  const redis = getRedis();
  return redis.smembers(DEV_INDEX_KEY);
}

/** Account ids seen on one device. */
export async function getDeviceUserIds(fp: string): Promise<string[]> {
  const redis = getRedis();
  return redis.smembers(DEV_USERS_KEY(fp));
}

/** Device fingerprints used by one account. */
export async function getUserDeviceIds(userId: string): Promise<string[]> {
  const redis = getRedis();
  return redis.smembers(USER_DEVS_KEY(userId));
}

/** How many accounts share this device (registration gate + risk flag). */
export async function getDeviceAccountCount(fp: string): Promise<number> {
  const redis = getRedis();
  return (await redis.smembers(DEV_USERS_KEY(fp))).length;
}

/* ------------------------------------------------------------------------ */
/* 设备环境标记(自动化/无头/虚拟机)                                           */
/* ------------------------------------------------------------------------ */

const DEV_META_KEY = (fp: string) => `assoc:devmeta:${fp}`;
const DEV_META_TTL_SECONDS = 90 * 24 * 60 * 60;

/**
 * Flags that prove scripted automation (Selenium/Puppeteer/Phantom). A
 * registration arriving with any of these is a bot, not a human — rejected
 * outright. Kept in sync with the client collector in `device-fp.ts`.
 */
export const AUTOMATION_FLAG_SET: ReadonlySet<string> = new Set([
  "webdriver",
  "phantom",
  "selenium",
]);

export type DeviceMeta = {
  flags: string[];
  updatedAt: number;
};

/**
 * Store the environment flags observed for a device fingerprint (webdriver,
 * headless, software-GL…). Best-effort, never throws.
 */
export async function recordDeviceFlags(
  fingerprint: string,
  flags: string[],
): Promise<void> {
  const fp = fingerprint.trim().toLowerCase();
  if (!isValidFingerprint(fp) || !Array.isArray(flags) || flags.length === 0) {
    return;
  }
  const redis = getRedis();
  try {
    const clean = flags
      .map((flag) => flag.trim().toLowerCase())
      .filter((flag) => /^[a-z0-9-]{2,24}$/.test(flag))
      .slice(0, 12);
    if (clean.length === 0) return;
    // Merge with any previously-seen flags for this device.
    const existing = await redis.get<DeviceMeta>(DEV_META_KEY(fp));
    const merged = [...new Set([...(existing?.flags ?? []), ...clean])];
    await redis.set(
      DEV_META_KEY(fp),
      { flags: merged, updatedAt: Date.now() } satisfies DeviceMeta,
      { ex: DEV_META_TTL_SECONDS },
    );
  } catch (error) {
    console.warn("[assoc] recordDeviceFlags failed", error);
  }
}

/** Flags per device fingerprint, for the risk console. */
export async function getDeviceFlagsMap(
  fps: string[],
): Promise<Map<string, string[]>> {
  const redis = getRedis();
  const map = new Map<string, string[]>();
  await Promise.all(
    fps.map(async (fp) => {
      const meta = await redis.get<DeviceMeta>(DEV_META_KEY(fp));
      if (meta && Array.isArray(meta.flags) && meta.flags.length > 0) {
        map.set(fp, meta.flags);
      }
    }),
  );
  return map;
}
