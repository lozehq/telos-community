import { Redis } from "@upstash/redis";

/**
 * Durable key/value layer for the API service (keys, quota, usage, config, health).
 *
 * - Production (Vercel): backed by Upstash Redis via REST env vars.
 * - Local/dev without env: falls back to an in-memory store so the app still runs
 *   (data is NOT persisted across restarts — dev only).
 *
 * Only the subset of Redis commands used by this project is implemented in the
 * in-memory fallback. Keep this surface small and mirror Upstash semantics.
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

const REST_URL = process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

export const isRedisConfigured = Boolean(REST_URL && REST_TOKEN);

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

let cachedClient: RedisLike | null = null;

export function getRedis(): RedisLike {
  if (cachedClient) return cachedClient;

  if (isRedisConfigured) {
    cachedClient = new Redis({
      url: REST_URL as string,
      token: REST_TOKEN as string,
    }) as unknown as RedisLike;
  } else {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "[redis] UPSTASH_REDIS_REST_URL/TOKEN not set — using in-memory store (NOT durable). Configure Upstash for production.",
      );
    }
    cachedClient = new InMemoryRedis();
  }

  return cachedClient;
}
