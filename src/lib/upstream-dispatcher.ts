import { readFileSync } from "node:fs";
import { Agent } from "undici";

/**
 * 上游网关(A 机 nginx)使用自签证书(按 IP 访问,域名未备案走不了 443)。
 * Next.js 运行时的全局 fetch 不继承 NODE_EXTRA_CA_CERTS,因此在应用层
 * 显式构建 undici dispatcher:
 *
 * - UPSTREAM_CA_FILE:网关 CA/自签证书路径(推荐 —— 只额外信任该证书,
 *   不影响进程内其他 TLS 校验);
 * - UPSTREAM_TLS_INSECURE=1:显式跳过上游证书校验(仅应急,勿长期开启);
 * - 两者都不设:返回 undefined,用系统默认 CA(公网证书场景)。
 *
 * dispatcher 进程级单例(连接池复用,SSE 长连接友好)。
 *
 * 注意:undici 依赖锁定在 6.x —— 必须与服务端 Node 22 内置 undici 主版本
 * 一致(dispatcher 协议跨大版本不兼容,否则报 invalid onRequestStart)。
 */

let cachedDispatcher: Agent | null | undefined;

export function getUpstreamDispatcher(): Agent | undefined {
  if (cachedDispatcher !== undefined) {
    return cachedDispatcher ?? undefined;
  }
  cachedDispatcher = null;
  try {
    const caFile = process.env.UPSTREAM_CA_FILE?.trim();
    if (caFile) {
      const ca = readFileSync(caFile, "utf-8");
      cachedDispatcher = new Agent({ connect: { ca } });
      console.log(`[proxy] upstream TLS: trusting CA file ${caFile}`);
    } else if (process.env.UPSTREAM_TLS_INSECURE === "1") {
      console.warn(
        "[proxy] UPSTREAM_TLS_INSECURE=1: skipping upstream TLS verification (emergency only)",
      );
      cachedDispatcher = new Agent({ connect: { rejectUnauthorized: false } });
    }
  } catch (error) {
    console.warn("[proxy] failed to build upstream TLS dispatcher", error);
    cachedDispatcher = null;
  }
  return cachedDispatcher ?? undefined;
}

/** 把 dispatcher 合并进 fetch init(类型上 dispatcher 是 undici 扩展)。 */
export function withUpstreamDispatcher(init: RequestInit): RequestInit {
  const dispatcher = getUpstreamDispatcher();
  if (!dispatcher) return init;
  return { ...init, dispatcher } as RequestInit;
}
