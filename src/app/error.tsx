"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] unhandled error", error);
  }, [error]);

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-card px-6 py-24 text-center">
      <p className="text-sm tracking-[0.16em] text-muted-foreground uppercase">
        Telos
      </p>
      <h1 className="mt-4 text-2xl font-semibold text-foreground">
        出现了一些问题
      </h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
        页面渲染时发生错误。请尝试刷新，若持续出现请联系管理员。
      </p>
      <div className="mt-8 flex items-center gap-3">
        <button
          onClick={reset}
          className="inline-flex h-10 items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
        >
          重试
        </button>
        <Link
          href="/"
          className="inline-flex h-10 items-center justify-center rounded-full border border-border px-5 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
        >
          返回首页
        </Link>
      </div>
    </div>
  );
}
