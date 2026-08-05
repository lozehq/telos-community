import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Pin Turbopack root to this app (avoids parent-folder lockfile confusion).
  turbopack: {
    root: path.resolve(process.cwd()),
  },
};

export default nextConfig;
