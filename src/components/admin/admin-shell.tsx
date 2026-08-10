"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  FileText,
  KeyRound,
  LayoutDashboard,
  Sparkles,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "总览", icon: LayoutDashboard, exact: true },
  { href: "/admin/users", label: "用户", icon: Users, exact: false },
  { href: "/admin/content", label: "内容", icon: FileText, exact: false },
  { href: "/admin/api", label: "API 服务", icon: KeyRound, exact: false },
  {
    href: "/admin/api-usage",
    label: "API 审计",
    icon: Activity,
    exact: false,
  },
  { href: "/admin/analytics", label: "访问分析", icon: BarChart3, exact: false },
] as const;

export function AdminShell({
  children,
  adminDisplayName,
  adminEmail,
}: {
  children: React.ReactNode;
  adminDisplayName: string;
  adminEmail: string;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <div className="mx-auto flex min-h-screen w-full max-w-7xl">
        <aside className="hidden w-56 shrink-0 border-r border-neutral-200 bg-white md:flex md:flex-col">
          <div className="border-b border-neutral-100 px-5 py-5">
            <Link href="/admin" className="flex items-center gap-2">
              <Sparkles className="size-4 text-violet-600" />
              <span className="font-mono text-sm font-bold tracking-tight">
                Telos Admin
              </span>
            </Link>
            <p className="mt-2 text-[11px] leading-4 text-neutral-400">
              运营后台 · Scheme B
            </p>
          </div>
          <nav className="flex flex-1 flex-col gap-1 p-3">
            {ADMIN_NAV_ITEMS.map((item) => {
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition",
                    isActive
                      ? "bg-neutral-900 text-white"
                      : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
                  )}
                >
                  <Icon className="size-4 opacity-80" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="border-t border-neutral-100 p-4">
            <p className="truncate text-sm font-medium text-neutral-800">
              {adminDisplayName}
            </p>
            <p className="truncate text-xs text-neutral-400">{adminEmail}</p>
            <Link
              href="/"
              className="mt-3 inline-block text-xs font-medium text-violet-600 hover:text-violet-700"
            >
              ← 返回前台
            </Link>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-neutral-200 bg-white px-4 py-3 md:px-8">
            <div className="md:hidden">
              <Link href="/admin" className="font-mono text-sm font-bold">
                Telos Admin
              </Link>
            </div>
            <div className="flex flex-wrap gap-2 md:hidden">
              {ADMIN_NAV_ITEMS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-full border border-neutral-200 px-2.5 py-1 text-xs text-neutral-600"
                >
                  {item.label}
                </Link>
              ))}
            </div>
            <p className="hidden text-xs text-neutral-400 md:block">
              用户 · 内容 · 访问地域
            </p>
          </header>
          <main className="flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
