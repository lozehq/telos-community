"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
  Ticket,
  UserCog,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { AgentWidget } from "@/components/admin/agent-widget";

const ADMIN_NAV_ITEMS = [
  { href: "/admin", label: "总览", icon: LayoutDashboard, exact: true },
  { href: "/admin/accounts", label: "账号中心", icon: UserCog, exact: false },
  { href: "/admin/redeem", label: "兑换码", icon: Ticket, exact: false },
  { href: "/admin/members", label: "用户与内容", icon: Users, exact: false },
  { href: "/admin/api", label: "API 中心", icon: KeyRound, exact: false },
  {
    href: "/admin/access",
    label: "密钥与 IP",
    icon: ShieldCheck,
    exact: false,
  },
  {
    href: "/admin/assoc",
    label: "关联风控",
    icon: Network,
    exact: false,
  },
  {
    href: "/admin/analytics",
    label: "访问分析",
    icon: BarChart3,
    exact: false,
  },
] as const;

const COLLAPSE_STORAGE_KEY = "telos-admin-sidebar-collapsed";

/**
 * Sidebar collapse preference as an external store so we can read it with
 * useSyncExternalStore — SSR-safe (server snapshot = expanded), no hydration
 * mismatch, and no setState-in-effect. Same-tab toggles notify local listeners;
 * cross-tab changes come through the `storage` event.
 */
const collapseListeners = new Set<() => void>();

function subscribeCollapse(callback: () => void): () => void {
  collapseListeners.add(callback);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", callback);
  }
  return () => {
    collapseListeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", callback);
    }
  };
}

function getCollapseSnapshot(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function getCollapseServerSnapshot(): boolean {
  return false;
}

function setCollapsePref(next: boolean): void {
  try {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? "1" : "0");
  } catch {
    // ignore storage errors
  }
  collapseListeners.forEach((listener) => listener());
}

function isItemActive(
  pathname: string,
  item: (typeof ADMIN_NAV_ITEMS)[number],
): boolean {
  return item.exact
    ? pathname === item.href
    : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function currentTitle(pathname: string): string {
  // Longest-prefix match so /admin/api-usage doesn't resolve to /admin.
  const match = [...ADMIN_NAV_ITEMS]
    .filter((item) => isItemActive(pathname, item))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.label ?? "总览";
}

/** Nav links body, reused by desktop sidebar and mobile drawer. */
function NavLinks({
  pathname,
  collapsed,
  onNavigate,
}: {
  pathname: string;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex flex-1 flex-col gap-1 p-3">
      {ADMIN_NAV_ITEMS.map((item) => {
        const active = isItemActive(pathname, item);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              collapsed && "justify-center px-0",
              active
                ? "bg-neutral-900 text-white shadow-sm"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0 opacity-90" />
            {!collapsed ? item.label : null}
          </Link>
        );
      })}
    </nav>
  );
}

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
  const collapsed = React.useSyncExternalStore(
    subscribeCollapse,
    getCollapseSnapshot,
    getCollapseServerSnapshot,
  );
  const [mobileOpen, setMobileOpen] = React.useState(false);

  function toggleCollapsed() {
    setCollapsePref(!collapsed);
  }

  const brand = (
    <Link href="/admin" className="flex items-center gap-2">
      <span className="flex size-7 items-center justify-center rounded-lg bg-neutral-900 text-white">
        <Sparkles className="size-4 text-violet-300" />
      </span>
      <span className="font-mono text-sm font-bold tracking-tight">
        Telos Admin
      </span>
    </Link>
  );

  const userFooter = (
    <div className="border-t border-border p-3">
      <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-violet-100 text-sm font-semibold text-violet-700">
          {adminDisplayName.trim().charAt(0) || "A"}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">
            {adminDisplayName}
          </p>
          <p className="truncate text-[11px] text-muted-foreground">
            {adminEmail}
          </p>
        </div>
      </div>
      <Link
        href="/"
        className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <LogOut className="size-3.5" />
        返回前台
      </Link>
    </div>
  );

  return (
    <div className="min-h-screen bg-secondary text-foreground">
      <Toaster />
      <div className="flex min-h-screen w-full">
        {/* Desktop sidebar */}
        <aside
          className={cn(
            "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card transition-[width] duration-200 md:flex",
            collapsed ? "w-16" : "w-60",
          )}
        >
          <div
            className={cn(
              "flex h-14 items-center border-b border-border px-4",
              collapsed && "justify-center px-0",
            )}
          >
            {collapsed ? (
              <Link
                href="/admin"
                className="flex size-8 items-center justify-center rounded-lg bg-neutral-900 text-white"
              >
                <Sparkles className="size-4 text-violet-300" />
              </Link>
            ) : (
              brand
            )}
          </div>
          <NavLinks pathname={pathname} collapsed={collapsed} />
          {!collapsed ? userFooter : null}
        </aside>

        {/* Main column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/90 px-4 backdrop-blur md:px-6">
            {/* Mobile: hamburger -> drawer */}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger
                className="flex size-9 items-center justify-center rounded-md border border-border text-muted-foreground md:hidden"
                aria-label="打开菜单"
              >
                <Menu className="size-4" />
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0">
                <div className="flex h-14 items-center border-b border-border px-4">
                  {brand}
                </div>
                <NavLinks
                  pathname={pathname}
                  collapsed={false}
                  onNavigate={() => setMobileOpen(false)}
                />
                {userFooter}
              </SheetContent>
            </Sheet>

            {/* Desktop: collapse toggle */}
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden size-9 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted md:flex"
              aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </button>

            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold text-foreground">
                {currentTitle(pathname)}
              </h1>
            </div>

            <div className="ml-auto flex items-center gap-3">
              <span className="hidden text-xs text-muted-foreground sm:block">
                运营后台
              </span>
              <span className="flex size-8 items-center justify-center rounded-full bg-violet-100 text-sm font-semibold text-violet-700">
                {adminDisplayName.trim().charAt(0) || "A"}
              </span>
            </div>
          </header>

          <main className="flex-1 px-4 py-6 md:px-6 md:py-8">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </main>
        </div>
      </div>
      <AgentWidget />
    </div>
  );
}
