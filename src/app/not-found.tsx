import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-card px-6 py-24 text-center">
      <p className="text-sm tracking-[0.16em] text-muted-foreground uppercase">
        Telos
      </p>
      <h1 className="mt-4 text-6xl font-bold tracking-tight text-foreground">
        404
      </h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
        你访问的页面不存在或已被移除。
      </p>
      <Link
        href="/"
        className="mt-8 inline-flex h-10 items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-medium text-white transition-colors hover:bg-neutral-800"
      >
        返回首页
      </Link>
    </div>
  );
}
