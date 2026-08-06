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
 */
class InMemoryRedis implements RedisLike {
  private strings = new Map<string, { value: unknown; expiresAt?: number }>();
  private sets = new Map<string, Set<string>>();
  private lists = new Map<string, unknown[]>();

  private isExpired(entry: { expiresAt?: number }): boolean {
    return typeof entry.expiresAt === "number" && Date.now() > entry.expiresAt;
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
    return "OK";
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (this.strings.delete(key)) removed += 1;
      if (this.sets.delete(key)) removed += 1;
      if (this.lists.delete(key)) removed += 1;
    }
    return removed;
  }

  async incrbyfloat(key: string, increment: number): Promise<number> {
    const entry = this.strings.get(key);
    const current =
      entry && !this.isExpired(entry) ? Number(entry.value) || 0 : 0;
    const next = current + increment;
    this.strings.set(key, { value: next });
    return next;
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
    return added;
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    const set = this.sets.get(key);
    if (!set) return 0;
    let removed = 0;
    for (const member of members) {
      if (set.delete(member)) removed += 1;
    }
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
    return list.length;
  }

  async ltrim(key: string, start: number, stop: number): Promise<unknown> {
    const list = this.lists.get(key);
    if (!list) return "OK";
    const normalizedStop = stop < 0 ? list.length + stop : stop;
    this.lists.set(key, list.slice(start, normalizedStop + 1));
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

  constructor(url: string) {
    this.client = new NativeRedisClient(url, {
      // Keep the connection resilient across transient network blips and
      // never let a single request hang forever waiting to reconnect.
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
    });

    // ioredis emits 'error' on the client; without a listener Node treats it as
    // an unhandled exception and crashes the process on a dropped connection.
    this.client.on("error", (error) => {
      console.error("[redis] native connection error:", error);
    });
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    return deserialize<T>(await this.client.get(key));
  }

  async set(
    key: string,
    value: unknown,
    options?: { ex?: number },
  ): Promise<unknown> {
    const payload = serialize(value);
    if (typeof options?.ex === "number") {
      return this.client.set(key, payload, "EX", options.ex);
    }
    return this.client.set(key, payload);
  }

  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return this.client.del(...keys);
  }

  async incrbyfloat(key: string, increment: number): Promise<number> {
    return Number(await this.client.incrbyfloat(key, increment));
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.client.sadd(key, ...members);
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.client.srem(key, ...members);
  }

  async smembers(key: string): Promise<string[]> {
    return this.client.smembers(key);
  }

  async lpush(key: string, ...values: unknown[]): Promise<number> {
    if (values.length === 0) return 0;
    return this.client.lpush(key, ...values.map(serialize));
  }

  async ltrim(key: string, start: number, stop: number): Promise<unknown> {
    return this.client.ltrim(key, start, stop);
  }

  async lrange<T = unknown>(
    key: string,
    start: number,
    stop: number,
  ): Promise<T[]> {
    const raw = await this.client.lrange(key, start, stop);
    return raw.map((item) => deserialize<T>(item) as T);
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
      console.warn(
        "[redis] No REDIS_URL or UPSTASH_REDIS_REST_URL/TOKEN set — using in-memory store (NOT durable). Data resets on every restart. Configure a durable Redis for production.",
      );
    }
    cachedClient = new InMemoryRedis();
  }

  return cachedClient;
}
