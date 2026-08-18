import { getRedis } from "@/lib/redis";

/**
 * 无限额度体验卡("unlimited pass")。
 *
 * 生效期间(api-auth 准入 + quota-store 结算都会查询):
 * - 调用不再预扣/结算任何 credit(免费池与会员套餐都不动);
 * - 用量、token、成本统计照常记录(经营大盘仍能看到活动消耗);
 * - 频率限制、IP 封禁、封号等风控不受影响。
 *
 * Redis 结构:
 *   redeem:unlimited:<userId> -> JSON 数组 UnlimitedGrant[](可多张叠加)
 *
 * 叠加规则:新卡的到期时间 = max(现在, 当前到期时间) + 时长,
 * 即连续兑换会顺延,不会浪费已有时间。撤销某张卡即从数组移除该笔,
 * 有效到期时间取剩余卡的 max(until)。
 */

export type UnlimitedGrant = {
  /** 来源记录 id(兑换记录 id),撤销时按它定位。 */
  id: string;
  /** 到期时间(ms epoch)。 */
  until: number;
  createdAt: number;
};

const KEY = (userId: string) => `redeem:unlimited:${userId}`;
// 防御性上限:正常运营不会达到,避免异常写入撑大单 key。
const MAX_GRANTS = 50;

async function loadGrants(userId: string): Promise<UnlimitedGrant[]> {
  const redis = getRedis();
  const raw = await redis.get<UnlimitedGrant[]>(KEY(userId));
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (g) =>
      g &&
      typeof g.id === "string" &&
      typeof g.until === "number" &&
      Number.isFinite(g.until),
  );
}

/** 读取并惰性清理已过期的卡(有清理时才回写)。 */
async function loadActiveGrants(userId: string): Promise<UnlimitedGrant[]> {
  const grants = await loadGrants(userId);
  const now = Date.now();
  const active = grants.filter((g) => g.until > now);
  if (active.length !== grants.length) {
    const redis = getRedis();
    if (active.length === 0) {
      await redis.del(KEY(userId));
    } else {
      await redis.set(KEY(userId), active);
    }
  }
  return active;
}

/**
 * 发放一张无限体验卡,返回新的有效到期时间(ms)。
 * 若已有进行中的卡,在其到期时间上顺延(时长可叠加)。
 */
export async function grantUnlimited(
  userId: string,
  grantId: string,
  seconds: number,
): Promise<number> {
  const redis = getRedis();
  const active = await loadActiveGrants(userId);
  const currentUntil = active.reduce((max, g) => Math.max(max, g.until), 0);
  const base = Math.max(Date.now(), currentUntil);
  const until = base + Math.max(1, Math.floor(seconds)) * 1000;
  active.push({ id: grantId, until, createdAt: Date.now() });
  await redis.set(KEY(userId), active.slice(-MAX_GRANTS));
  return until;
}

/** 当前无限体验到期时间(ms);0 = 无生效中的卡。 */
export async function getUnlimitedUntil(userId: string): Promise<number> {
  const active = await loadActiveGrants(userId);
  return active.reduce((max, g) => Math.max(max, g.until), 0);
}

export async function isUnlimitedActive(userId: string): Promise<boolean> {
  return (await getUnlimitedUntil(userId)) > Date.now();
}

/** 撤销某一张卡(按来源记录 id)。返回是否真的移除了。 */
export async function revokeUnlimited(
  userId: string,
  grantId: string,
): Promise<boolean> {
  const redis = getRedis();
  const grants = await loadGrants(userId);
  const next = grants.filter((g) => g.id !== grantId);
  if (next.length === grants.length) return false;
  if (next.length === 0) {
    await redis.del(KEY(userId));
  } else {
    await redis.set(KEY(userId), next);
  }
  return true;
}

/** 管理后台用:列出用户所有未过期的卡。 */
export async function listUnlimitedGrants(
  userId: string,
): Promise<UnlimitedGrant[]> {
  return loadActiveGrants(userId);
}
