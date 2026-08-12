import { Redis } from "@upstash/redis";
import { Redis as NativeRedisClient } from "ioredis";

/**
 * Durable key/value layer for the API service (keys, quota, usage, config, health).
 *
 * Backend selection (first match wins):
 * 1. REDIS_URL                       -> native Redis via ioredis (self-hosted VPS)
 * 2. UPSTASH_REDIS_REST_URL/TOKEN    -> Upstash REST (serverless / Vercel)
 * 3. none                            -> in-memory (dev only; NOT durable)
 *
 * All backends expose the same JSON-auto-(de)serialize semantics as
 * @upstash/redis, so callers store/read plain JS values.
 */

export type RedisLike = {
  get<T = unknown>(key: string): Promise<T | null>;
  set(
    key: string,
    value: unknown,
    options?: { ex?: number },
  ): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  incrbyfloat(key: string, increment: number): Promise<number>;
  /** Atomic integer increment. Returns the value AFTER incrementing. */
  incr(key: string): Promise<number>;
  /** Set a TTL (seconds) on an existing key. Returns 1 if set, 0 if no key. */
  expire(key: string, seconds: number): Promise<number>;
  sadd(key: string, ...members: string[]): Promise<number>;
  srem(key: string, ...members: string[]): Promise<number>;
  smembers(key: string): Promise<string[]>;
  lpush(key: string, ...values: unknown[]): Promise<number>;
  ltrim(key: string, start: number, stop: number): Promise<unknown>;
  lrange<T = unknown>(key: string, start: number, stop: number): Promise<T[]>;
};

const NATIVE_URL = process.env.REDIS_URL;
const REST_URL = process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

const isNativeRedisConfigured = Boolean(NATIVE_URL);
const isUpstashConfigured = Boolean(REST_URL && REST_TOKEN);

/** True when any durable backend (native Redis or Upstash) is configured. */
export const isRedisConfigured = isNativeRedisConfigured || isUpstashConfigured;

/** Serverless platforms have an ephemeral filesystem; skip disk snapshots. */
function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.VERCEL_ENV,
  );
}

/**
 * Serialize a JS value the same way @upstash/redis does: JSON everything.
 * This round-trips strings, numbers, and objects losslessly and stays
 * compatible with native INCRBYFLOAT (JSON.stringify(1.5) === "1.5").
 */
function serialize(value: unknown): string {
  return JSON.stringify(value);
}

/**
 * Inverse of {@link serialize}. Falls back to the raw string when the stored
 * value is not valid JSON (e.g. a counter written directly by INCRBYFLOAT).
 */
function deserialize<T>(raw: string | null): T | null {
  if (raw === null || raw === undefined) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return raw as unknown as T;
  }
}

/**
 * In-memory fallback. Values are stored as already-parsed JS values to mirror
 * how @upstash/redis auto-serializes/deserializes JSON.
 *
 * When NOT running on a serverless platform (local dev, self-hosted VPS), the
 * store is periodically snapshotted to `data/redis-snapshot.json` so a process
 * restart does not lose API keys, quota, or rate-limit state. On serverless
 * (Vercel) the filesystem is ephemeral, so the snapshot is skipped and the
 * store remains purely in-memory — configure a real Redis there.
 */
class InMemoryRedis implements RedisLike {
  private strings = new Map<string, { value: unknown; expiresAt?: number }>();
  private sets = new Map<string, Set<string>>();
  private lists = new Map<string, unknown[]>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private static readonly SNAPSHOT_FILE = "redis-snapshot.json";
  private static readonly PERSIST_DEBOUNCE_MS = 2000;

  constructor() {
    if (!isServerlessRuntime()) {
      this.restoreFromDisk();
    }
  }

  private isExpired(entry: { expiresAt?: number }): boolean {
    return typeof entry.expiresAt === "number" && Date.now() > entry.expiresAt;
  }

  /** Schedule a debounced write of the full state to disk. */
  private schedulePersist(): void {
    if (isServerlessRuntime()) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persistToDisk();
    }, InMemoryRedis.PERSIST_DEBOUNCE_MS);
  }

  private async persistToDisk(): Promise<void> {
    try {
      const snapshot = {
        strings: Object.fromEntries(this.strings),
        sets: Object.fromEntries(
          [...this.sets].map(([key, set]) => [key, [...set]]),
        ),
        lists: Object.fromEntries(this.lists),
      };
      const { writeJsonFile } = await import("@/lib/json-store");
      await writeJsonFile(InMemoryRedis.SNAPSHOT_FILE, snapshot);
    } catch (error) {
      console.warn("[redis] in-memory snapshot write failed", error);
    }
  }

  private restoreFromDisk(): void {
    void (async () => {
      try {
        const { readJsonFile } = await import("@/lib/json-store");
        const snapshot = await readJsonFile<{
          strings?: Record<string, { value: unknown; expiresAt?: number }>;
          sets?: Record<string, string[]>;
          lists?: Record<string, unknown[]>;
        }>(InMemoryRedis.SNAPSHOT_FILE, {});
        if (snapshot.strings) {
          for (const [key, entry] of Object.entries(snapshot.strings)) {
            if (!this.isExpired(entry)) this.strings.set(key, entry);
          }
        }
        if (snapshot.sets) {
          for (const [key, members] of Object.entries(snapshot.sets)) {
            this.sets.set(key, new Set(members));
          }
        }
        if (snapshot.lists) {
          for (const [key, list] of Object.entries(snapshot.lists)) {
            this.lists.set(key, list);
          }
        }
      } catch {
        // No snapshot yet or unreadable — start empty.
      }
    })();
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    const entry = this.strings.get(key);
    if (!entry) return null;
    if (this.isExpired(entry)) {
      this.strings.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set(
    key: string,
    value: unknown,
    options?: { ex?: number },
  ): Promise<unknown> {
    this.strings.set(key, {
      value,
      expiresAt:
        typeof options?.ex === "number"
          ? Date.now() + options.ex * 1000
          : undefined,
    });
    this.schedulePersist();
    return "OK";
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (this.strings.delete(key)) removed += 1;
      if (this.sets.delete(key)) removed += 1;
      if (this.lists.delete(key)) removed += 1;
    }
    if (removed > 0) this.schedulePersist();
    return removed;
  }

  async incrbyfloat(key: string, increment: number): Promise<number> {
    const entry = this.strings.get(key);
    const current =
      entry && !this.isExpired(entry) ? Number(entry.value) || 0 : 0;
    const next = current + increment;
    this.strings.set(key, { value: next });
    this.schedulePersist();
    return next;
  }

  async incr(key: string): Promise<number> {
    const entry = this.strings.get(key);
    // Preserve an existing (non-expired) entry so its TTL is kept, matching
    // Redis INCR semantics (INCR never alters an existing key's expiry).
    const live = entry && !this.isExpired(entry) ? entry : undefined;
    const current = live ? Number(live.value) || 0 : 0;
    const next = current + 1;
    this.strings.set(key, {
      value: next,
      expiresAt: live ? live.expiresAt : undefined,
    });
    this.schedulePersist();
    return next;
  }

  async expire(key: string, seconds: number): Promise<number> {
    const entry = this.strings.get(key);
    if (!entry || this.isExpired(entry)) {
      if (entry) this.strings.delete(key);
      return 0;
    }
    entry.expiresAt = Date.now() + seconds * 1000;
    this.strings.set(key, entry);
    this.schedulePersist();
    return 1;
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    const set = this.sets.get(key) ?? new Set<string>();
    let added = 0;
    for (const member of members) {
      if (!set.has(member)) {
        set.add(member);
        added += 1;
      }
    }
    this.sets.set(key, set);
    if (added > 0) this.schedulePersist();
    return added;
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    const set = this.sets.get(key);
    if (!set) return 0;
    let removed = 0;
    for (const member of members) {
      if (set.delete(member)) removed += 1;
    }
    if (removed > 0) this.schedulePersist();
    return removed;
  }

  async smembers(key: string): Promise<string[]> {
    return [...(this.sets.get(key) ?? [])];
  }

  async lpush(key: string, ...values: unknown[]): Promise<number> {
    const list = this.lists.get(key) ?? [];
    // Upstash LPUSH inserts each value at the head, so reverse to match order.
    list.unshift(...[...values].reverse());
    this.lists.set(key, list);
    this.schedulePersist();
    return list.length;
  }

  async ltrim(key: string, start: number, stop: number): Promise<unknown> {
    const list = this.lists.get(key);
    if (!list) return "OK";
    const normalizedStop = stop < 0 ? list.length + stop : stop;
    this.lists.set(key, list.slice(start, normalizedStop + 1));
    this.schedulePersist();
    return "OK";
  }

  async lrange<T = unknown>(
    key: string,
    start: number,
    stop: number,
  ): Promise<T[]> {
    const list = (this.lists.get(key) ?? []) as T[];
    const normalizedStop = stop < 0 ? list.length + stop : stop;
    return list.slice(start, normalizedStop + 1);
  }
}

/**
 * Native Redis backend (self-hosted) backed by ioredis over a TCP connection.
 *
 * ioredis speaks the raw RESP protocol and stores everything as strings, so we
 * apply the same JSON (de)serialization as {@link serialize}/{@link deserialize}
 * to stay byte-for-byte compatible with the Upstash and in-memory backends.
 *
 * Set members are kept as raw strings (they are always string IDs here), which
 * matches both native SMEMBERS and the in-memory fallback.
 */
class NativeRedis implements RedisLike {
  private readonly client: NativeRedisClient;
  /**
   * Used whenever the native connection is not ready (e.g. local dev without a
   * Redis running, or a transient outage). Keeps the app serving instead of
   * throwing MaxRetriesPerRequestError. When the connection recovers we resume
   * using the real Redis automatically.
   */
  private readonly fallback = new InMemoryRedis();
  private hasWarnedUnavailable = false;

  constructor(url: string) {
    this.client = new NativeRedisClient(url, {
      // Fail fast instead of hanging when Redis is down: don't queue commands
      // while offline, and cap connect time. Individual commands then either
      // succeed against a ready connection or fall back to in-memory.
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
      enableOfflineQueue: false,
      enableReadyCheck: true,
      // Keep trying to (re)connect in the background so we auto-recover, but
      // back off so we don't spin hot when Redis is absent.
      retryStrategy: (attempt) => Math.min(attempt * 300, 5000),
    });

    // ioredis emits 'error' on the client; without a listener Node treats it as
    // an unhandled exception and crashes the process on a dropped connection.
    this.client.on("error", (error) => {
      this.warnUnavailableOnce(error);
    });
  }

  private warnUnavailableOnce(error: unknown): void {
    if (this.hasWarnedUnavailable) return;
    this.hasWarnedUnavailable = true;
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[redis] native Redis unavailable — using in-memory store (NOT durable) until it recovers. Detail: ${detail}`,
    );
  }

  /** True only when the socket is connected and ready for commands. */
  private get isReady(): boolean {
    return this.client.status === "ready";
  }

  /**
   * Run a command against the real Redis when it's ready, otherwise (or on a
   * connection-level failure) transparently use the in-memory fallback so the
   * request never 500s on a missing/blipping Redis.
   */
  private async run<T>(
    nativeOp: () => Promise<T>,
    fallbackOp: () => Promise<T>,
  ): Promise<T> {
    if (!this.isReady) {
      this.warnUnavailableOnce("connection not ready");
      return fallbackOp();
    }
    try {
      return await nativeOp();
    } catch (error) {
      this.warnUnavailableOnce(error);
      return fallbackOp();
    }
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    return this.run(
      async () => deserialize<T>(await this.client.get(key)),
      () => this.fallback.get<T>(key),
    );
  }

  async set(
    key: string,
    value: unknown,
    options?: { ex?: number },
  ): Promise<unknown> {
    const payload = serialize(value);
    return this.run(
      () =>
        typeof options?.ex === "number"
          ? this.client.set(key, payload, "EX", options.ex)
          : this.client.set(key, payload),
      () => this.fallback.set(key, value, options),
    );
  }

  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return this.run(
      () => this.client.del(...keys),
      () => this.fallback.del(...keys),
    );
  }

  async incrbyfloat(key: string, increment: number): Promise<number> {
    return this.run(
      async () => Number(await this.client.incrbyfloat(key, increment)),
      () => this.fallback.incrbyfloat(key, increment),
    );
  }

  async incr(key: string): Promise<number> {
    return this.run(
      async () => Number(await this.client.incr(key)),
      () => this.fallback.incr(key),
    );
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.run(
      async () => Number(await this.client.expire(key, seconds)),
      () => this.fallback.expire(key, seconds),
    );
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.run(
      () => this.client.sadd(key, ...members),
      () => this.fallback.sadd(key, ...members),
    );
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.run(
      () => this.client.srem(key, ...members),
      () => this.fallback.srem(key, ...members),
    );
  }

  async smembers(key: string): Promise<string[]> {
    return this.run(
      () => this.client.smembers(key),
      () => this.fallback.smembers(key),
    );
  }

  async lpush(key: string, ...values: unknown[]): Promise<number> {
    if (values.length === 0) return 0;
    return this.run(
      () => this.client.lpush(key, ...values.map(serialize)),
      () => this.fallback.lpush(key, ...values),
    );
  }

  async ltrim(key: string, start: number, stop: number): Promise<unknown> {
    return this.run(
      () => this.client.ltrim(key, start, stop),
      () => this.fallback.ltrim(key, start, stop),
    );
  }

  async lrange<T = unknown>(
    key: string,
    start: number,
    stop: number,
  ): Promise<T[]> {
    return this.run(
      async () => {
        const raw = await this.client.lrange(key, start, stop);
        return raw.map((item) => deserialize<T>(item) as T);
      },
      () => this.fallback.lrange<T>(key, start, stop),
    );
  }
}

let cachedClient: RedisLike | null = null;

export function getRedis(): RedisLike {
  if (cachedClient) return cachedClient;

  if (isNativeRedisConfigured) {
    // Preferred for self-hosted deployments: a real Redis with AOF/RDB
    // persistence survives process restarts and redeploys.
    cachedClient = new NativeRedis(NATIVE_URL as string);
  } else if (isUpstashConfigured) {
    cachedClient = new Redis({
      url: REST_URL as string,
      token: REST_TOKEN as string,
    }) as unknown as RedisLike;
  } else {
    if (process.env.NODE_ENV === "production") {
      console.error(
        "[redis] CRITICAL: No REDIS_URL or UPSTASH_REDIS_REST_URL/TOKEN set in production. " +
          "Using in-memory store — API keys, quota, and rate-limit state are NOT durable and NOT shared across instances. " +
          "Configure a durable Redis (REDIS_URL or UPSTASH_REDIS_REST_URL/TOKEN) before serving real traffic.",
      );
    }
    cachedClient = new InMemoryRedis();
  }

  return cachedClient;
}
