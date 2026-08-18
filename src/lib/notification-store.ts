import { randomUUID } from "node:crypto";
import { getRedis, isRedisConfigured } from "@/lib/redis";

/**
 * 站内通知中心。
 *
 * 存储(Redis,遵循项目键名约定):
 *   notif:items:<userId>   list,LPUSH 最新在前,LTRIM 50 条封顶
 *   notif:unread:<userId>  set,未读通知 id(未读数 = smembers().length)
 *   notif:once:<userId>:<dedupeKey>  阈值/周期事件去重(SET + EX TTL)
 *
 * 无 Redis 的本地开发退化为进程内 Map(不持久,仅调试用)。
 */

export type NotificationType = "plan" | "quota" | "ban" | "comment" | "system";

export type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** 点击跳转(可选),如 /account。 */
  href?: string;
  createdAt: number;
};

export type NotificationView = NotificationItem & { read: boolean };

const MAX_ITEMS = 50;

const ITEMS_KEY = (userId: string) => `notif:items:${userId}`;
const UNREAD_KEY = (userId: string) => `notif:unread:${userId}`;
const ONCE_KEY = (userId: string, dedupeKey: string) =>
  `notif:once:${userId}:${dedupeKey}`;

/* ---------------- 内存兜底(无 Redis 的本地开发) ---------------- */

const memoryItems = new Map<string, NotificationItem[]>();
const memoryUnread = new Map<string, Set<string>>();
const memoryOnce = new Map<string, number>();

function memoryPush(userId: string, item: NotificationItem): void {
  const items = memoryItems.get(userId) ?? [];
  items.unshift(item);
  memoryItems.set(userId, items.slice(0, MAX_ITEMS));
  const unread = memoryUnread.get(userId) ?? new Set<string>();
  unread.add(item.id);
  memoryUnread.set(userId, unread);
}

/* ---------------- 写入 ---------------- */

/** 追加一条通知(最新在前,50 条封顶)。失败不阻塞调用方。 */
export async function notify(
  userId: string,
  input: { type: NotificationType; title: string; body: string; href?: string },
): Promise<NotificationItem | null> {
  const item: NotificationItem = {
    id: randomUUID(),
    createdAt: Date.now(),
    type: input.type,
    title: input.title,
    body: input.body,
    href: input.href,
  };
  if (!isRedisConfigured) {
    memoryPush(userId, item);
    return item;
  }
  try {
    const redis = getRedis();
    await redis.lpush(ITEMS_KEY(userId), item);
    await redis.ltrim(ITEMS_KEY(userId), 0, MAX_ITEMS - 1);
    await redis.sadd(UNREAD_KEY(userId), item.id);
    return item;
  } catch (error) {
    console.warn("[notification-store] notify failed", error);
    return null;
  }
}

/**
 * 去重通知:同一 dedupeKey 在 TTL 内只发一次(额度告警、到期提醒等阈值事件,
 * 防止每次请求都刷一条)。返回是否真正发出。
 */
export async function notifyOnce(
  userId: string,
  dedupeKey: string,
  ttlSeconds: number,
  input: { type: NotificationType; title: string; body: string; href?: string },
): Promise<boolean> {
  if (!isRedisConfigured) {
    const key = ONCE_KEY(userId, dedupeKey);
    const expiresAt = memoryOnce.get(key) ?? 0;
    if (expiresAt > Date.now()) return false;
    memoryOnce.set(key, Date.now() + ttlSeconds * 1000);
    await notify(userId, input);
    return true;
  }
  try {
    const redis = getRedis();
    const key = ONCE_KEY(userId, dedupeKey);
    const existing = await redis.get(key);
    if (existing !== null) return false;
    await redis.set(key, 1, { ex: ttlSeconds });
    await notify(userId, input);
    return true;
  } catch (error) {
    console.warn("[notification-store] notifyOnce failed", error);
    return false;
  }
}

/* ---------------- 读取 ---------------- */

/** 通知列表(最新在前)+ 未读数。 */
export async function listNotifications(
  userId: string,
  limit = MAX_ITEMS,
): Promise<{ items: NotificationView[]; unreadCount: number }> {
  if (!isRedisConfigured) {
    const items = memoryItems.get(userId) ?? [];
    const unread = memoryUnread.get(userId) ?? new Set<string>();
    return {
      items: items
        .slice(0, limit)
        .map((item) => ({ ...item, read: !unread.has(item.id) })),
      unreadCount: unread.size,
    };
  }
  try {
    const redis = getRedis();
    const [raw, unreadIds] = await Promise.all([
      redis.lrange<NotificationItem>(ITEMS_KEY(userId), 0, limit - 1),
      redis.smembers(UNREAD_KEY(userId)),
    ]);
    const unread = new Set(unreadIds);
    const items = (Array.isArray(raw) ? raw : []).map((item) => ({
      ...item,
      read: !unread.has(item.id),
    }));
    return { items, unreadCount: unread.size };
  } catch (error) {
    console.warn("[notification-store] list failed", error);
    return { items: [], unreadCount: 0 };
  }
}

/* ---------------- 已读 ---------------- */

export async function markRead(userId: string, id: string): Promise<void> {
  if (!isRedisConfigured) {
    memoryUnread.get(userId)?.delete(id);
    return;
  }
  try {
    await getRedis().srem(UNREAD_KEY(userId), id);
  } catch (error) {
    console.warn("[notification-store] markRead failed", error);
  }
}

export async function markAllRead(userId: string): Promise<void> {
  if (!isRedisConfigured) {
    memoryUnread.set(userId, new Set());
    return;
  }
  try {
    await getRedis().del(UNREAD_KEY(userId));
  } catch (error) {
    console.warn("[notification-store] markAllRead failed", error);
  }
}
