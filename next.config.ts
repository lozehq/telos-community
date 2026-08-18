import type { NextConfig } from "next";
import path from "node:path";

const isDev = process.env.NODE_ENV === "development";

// 内容安全策略:Next.js hydration 需要内联脚本;dev 下 Turbopack 还需要 eval。
// object-src 'none' + frame-ancestors 'none' + base-uri 'self' 是主要收益。
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  // Tailwind 编译产物是外链样式表,但组件大量用内联 style 属性。
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  // 站内 fetch 走同源;PostHog / Vercel Analytics 等遥测走 https。
  "connect-src 'self' https:",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  // 不暴露 Next.js 指纹。
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          // 老浏览器兜底(CSP frame-ancestors 的现代等价物)。
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
  // Pin Turbopack root to this app (avoids parent-folder lockfile confusion).
  turbopack: {
    root: path.resolve(process.cwd()),
  },
  // geoip-lite ships large binary .dat datasets it require()s at runtime from
  // its own node_modules folder. Keep it external so the bundler never inlines
  // it (which would break those file paths); it's only used in Node routes.
  serverExternalPackages: ["geoip-lite"],
  experimental: {
    // 客户端路由缓存:动态页面 30s 内重复/回退导航直接复用本地缓存,
    // 不再每次都回源 SSR(默认 dynamic:0 = 每次切换页面都全量请求服务器)。
    // 管理后台的写操作都走 router.refresh() 主动失效,不受此缓存影响。
    staleTimes: {
      dynamic: 30,
      static: 300,
    },
  },
};

export default nextConfig;
