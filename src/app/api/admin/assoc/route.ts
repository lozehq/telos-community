import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getAssocOverview } from "@/lib/admin";
import { banIp, unbanIp } from "@/lib/ip-access-store";
import { setUserBanned } from "@/lib/user-store";
import { setUserQuotaLimit } from "@/lib/quota-store";
import { getIpIntel } from "@/lib/ip-intel";
import { notify } from "@/lib/notification-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Account-association risk console.
 * GET  -> IP -> accounts groups + summary stats.
 * POST -> moderation action:
 *   { action: "banIp",    ip, reason? }          全局封禁该 IP
 *   { action: "unbanIp",  ip }                   解除 IP 封禁
 *   { action: "banUser",  userId, reason? }      封号(登录/会话/API 全部失效)
 *   { action: "unbanUser", userId }              解封账号
 *   { action: "setQuota", userId, limitCredits } 设置该账号总额度(限额)
 */
export async function GET() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }
  try {
    const overview = await getAssocOverview();
    return NextResponse.json(overview);
  } catch (error) {
    console.error("[admin/assoc] GET failed", error);
    return NextResponse.json({ error: "获取关联数据失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as {
    action?: string;
    ip?: string;
    userId?: string;
    userIds?: string[];
    reason?: string;
    limitCredits?: number;
  };

  try {
    switch (body.action) {
      case "banIp": {
        if (!body.ip?.trim()) {
          return NextResponse.json({ error: "缺少 ip" }, { status: 400 });
        }
        await banIp({
          ip: body.ip,
          reason: body.reason ?? "关联风控封禁",
          by: admin.email,
        });
        return NextResponse.json({ ok: true });
      }
      case "unbanIp": {
        if (!body.ip?.trim()) {
          return NextResponse.json({ error: "缺少 ip" }, { status: 400 });
        }
        await unbanIp({ ip: body.ip });
        return NextResponse.json({ ok: true });
      }
      case "banUser":
      case "unbanUser": {
        if (!body.userId) {
          return NextResponse.json({ error: "缺少 userId" }, { status: 400 });
        }
        if (body.userId === admin.id) {
          return NextResponse.json(
            { error: "不能操作自己的账号" },
            { status: 400 },
          );
        }
        const banned = body.action === "banUser";
        // Default reason names the abuse so the banned user sees exactly why
        // when they next call the API or try to log in.
        const reason =
          body.reason?.trim() || "检测到注册/关联多个账号，滥用平台资源";
        const updated = await setUserBanned(body.userId, banned, reason);
        if (!updated) {
          return NextResponse.json(
            { error: "用户不存在或为管理员(不可封禁)" },
            { status: 400 },
          );
        }
        // 站内通知:封号/解封结果与原因同步到用户的通知中心。
        await notify(body.userId, {
          type: "ban",
          title: banned ? "账号已被封禁" : "账号已解封",
          body: banned
            ? `原因:${reason}。封禁期间无法登录、会话与 API 密钥均不可用;如有疑问请联系管理员。`
            : "你的账号已恢复正常,可继续登录与调用 API。",
          href: "/account",
        });
        return NextResponse.json({ ok: true });
      }
      case "banUsers": {
        // 批量封号(关联风控"一键全部封号"):跳过管理员与操作者本人,
        // 逐个写封禁标记 + 站内通知,返回成功/跳过计数。
        const userIds = Array.isArray(body.userIds)
          ? [...new Set(body.userIds.filter((id) => typeof id === "string" && id))]
          : [];
        if (userIds.length === 0) {
          return NextResponse.json({ error: "缺少 userIds" }, { status: 400 });
        }
        if (userIds.length > 500) {
          return NextResponse.json(
            { error: "单次最多批量封禁 500 个账号" },
            { status: 400 },
          );
        }
        const reason =
          body.reason?.trim() || "检测到注册/关联多个账号，滥用平台资源";
        let bannedCount = 0;
        let skipped = 0;
        for (const userId of userIds) {
          if (userId === admin.id) {
            skipped += 1;
            continue;
          }
          const updated = await setUserBanned(userId, true, reason);
          if (updated) {
            bannedCount += 1;
            await notify(userId, {
              type: "ban",
              title: "账号已被封禁",
              body: `原因:${reason}。封禁期间无法登录、会话与 API 密钥均不可用;如有疑问请联系管理员。`,
              href: "/account",
            });
          } else {
            skipped += 1;
          }
        }
        return NextResponse.json({ ok: true, banned: bannedCount, skipped });
      }
      case "setQuota": {
        if (!body.userId || typeof body.limitCredits !== "number") {
          return NextResponse.json(
            { error: "缺少 userId 或 limitCredits" },
            { status: 400 },
          );
        }
        await setUserQuotaLimit(body.userId, body.limitCredits);
        await notify(body.userId, {
          type: "quota",
          title: "免费额度已调整",
          body: `管理员已将你的免费额度上限调整为 ${body.limitCredits} credits。`,
          href: "/account",
        });
        return NextResponse.json({ ok: true });
      }
      case "checkIp": {
        // On-demand VPN/proxy/datacenter lookup for one IP (bypasses cache).
        if (!body.ip?.trim()) {
          return NextResponse.json({ error: "缺少 ip" }, { status: 400 });
        }
        const intel = await getIpIntel(body.ip, { refresh: true });
        if (!intel) {
          return NextResponse.json(
            { error: "查询失败(网络或限流),请稍后再试" },
            { status: 502 },
          );
        }
        return NextResponse.json({ ok: true, intel });
      }
      default:
        return NextResponse.json({ error: "未知操作" }, { status: 400 });
    }
  } catch (error) {
    console.error("[admin/assoc] POST failed", error);
    return NextResponse.json({ error: "操作失败" }, { status: 500 });
  }
}
