"use client";

import { useEffect } from "react";

/**
 * Deploys replace hashed JS chunks; tabs still open on the old build then fail
 * with ChunkLoadError and spam the console. Navigation fetch failures during a
 * deploy/restart window surface as `TypeError: network error`. Detect both and
 * hard-reload ONCE per minute (sessionStorage guard against reload loops).
 */
export function ChunkErrorReload() {
  useEffect(() => {
    const STORAGE_KEY = "telos-chunk-reload-at";

    function tryReload() {
      const last = Number(sessionStorage.getItem(STORAGE_KEY) ?? 0);
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(STORAGE_KEY, String(Date.now()));
      window.location.reload();
    }

    function isChunkError(text: string): boolean {
      return (
        text.includes("ChunkLoadError") ||
        text.includes("Loading chunk") ||
        text.includes("Failed to fetch dynamically imported module")
      );
    }

    // 部署/重启窗口期内的导航 fetch 失败(RSC 载荷请求),自愈方式同上。
    function isTransientNetworkError(text: string): boolean {
      return (
        text === "TypeError: network error" ||
        text.includes("network error") ||
        text.includes("NetworkError") ||
        text.includes("Failed to fetch")
      );
    }

    function onError(event: ErrorEvent) {
      const message = String(event.message ?? "");
      const name = String((event.error as Error | undefined)?.name ?? "");
      if (
        isChunkError(message) ||
        isChunkError(name) ||
        isTransientNetworkError(message) ||
        isTransientNetworkError(`${name}: ${message}`)
      ) {
        tryReload();
      }
    }

    function onRejection(event: PromiseRejectionEvent) {
      const reason = event.reason as Error | undefined;
      const name = String(reason?.name ?? "");
      const message = String(reason?.message ?? "");
      if (
        isChunkError(name) ||
        isChunkError(message) ||
        isTransientNetworkError(message) ||
        isTransientNetworkError(`${name}: ${message}`)
      ) {
        tryReload();
      }
    }

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}
