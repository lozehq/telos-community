import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Pin Turbopack root to this app (avoids parent-folder lockfile confusion).
  turbopack: {
    root: path.resolve(process.cwd()),
  },
  // geoip-lite ships large binary .dat datasets it require()s at runtime from
  // its own node_modules folder. Keep it external so the bundler never inlines
  // it (which would break those file paths); it's only used in Node routes.
  serverExternalPackages: ["geoip-lite"],
};

export default nextConfig;
