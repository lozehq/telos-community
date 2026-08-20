"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  CodeIcon,
  GlobeIcon,
  MessagesSquare,
  LayersIcon,
  UserPlusIcon,
  Star,
  FileText,
  Shield,
  RotateCcw,
  Handshake,
  Leaf,
  HelpCircle,
  DollarSign,
  BarChart,
  PlugIcon,
  MenuIcon,
  XIcon,
} from "lucide-react";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuList,
  NavigationMenuItem,
  NavigationMenuTrigger,
  NavigationMenuLink,
  type NavItemType,
  NavGridCard,
  NavSmallItem,
  NavLargeItem,
  NavItemMobile,
} from "@/components/ui/navigation-menu";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { EarlyMemberBadge } from "@/components/early-member-badge";
import { MemberPlanBadge } from "@/components/member-plan-badge";
import { NotificationBell } from "@/components/notification-bell";
import { EmailVerifyBanner } from "@/components/email-verify-banner";
import { TelosLogo } from "@/components/telos-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import type { PublicUserProfile } from "@/lib/user-store";

// 产品导航下拉:内容全部占位为「敬请期待」,保留 3 大卡片 + 5 小项的位置、
// 图标与 href 锚点 —— 以后开发时直接替换对应项的 title/description/href 即可。
export const labLinks: NavItemType[] = [
  {
    title: "敬请期待",
    href: "#models",
    description: "敬请期待",
    icon: GlobeIcon,
  },
  {
    title: "敬请期待",
    href: "#deploy",
    description: "敬请期待",
    icon: LayersIcon,
  },
  {
    title: "敬请期待",
    href: "#collaboration",
    description: "敬请期待",
    icon: UserPlusIcon,
  },
  {
    title: "敬请期待",
    href: "#analytics",
    icon: BarChart,
  },
  {
    title: "敬请期待",
    href: "#integrations",
    icon: PlugIcon,
  },
  {
    title: "敬请期待",
    href: "#marketplace",
    icon: DollarSign,
  },
  {
    title: "敬请期待",
    href: "#security",
    icon: Shield,
  },
  {
    title: "敬请期待",
    href: "#api",
    icon: CodeIcon,
  },
];

export const companyLinks: NavItemType[] = [
  {
    title: "活跃论坛",
    href: "/#topics",
    description: "可以发帖子互相交流的地方",
    icon: MessagesSquare,
  },
  {
    title: "用户故事",
    href: "#stories",
    description: "看看创作者如何用 AI 做出成果",
    icon: Star,
  },
  {
    title: "服务条款",
    href: "#terms",
    description: "了解平台使用规则与约定",
    icon: FileText,
  },
  {
    title: "隐私政策",
    href: "#privacy",
    description: "我们如何保护你的数据与隐私",
    icon: Shield,
  },
  {
    title: "退款说明",
    href: "#refund",
    description: "订阅与付费相关退订规则",
    icon: RotateCcw,
  },
  {
    title: "合作伙伴",
    href: "#partnerships",
    icon: Handshake,
    description: "携手共建 AI 生态",
  },
  {
    title: "博客",
    href: "#blog",
    icon: Leaf,
    description: "教程、洞察与产品动态",
  },
  {
    title: "帮助中心",
    href: "#help",
    icon: HelpCircle,
    description: "常见问题与使用指南",
  },
];

type SiteHeaderProps = {
  currentUser?: PublicUserProfile | null;
};

export default function SiteHeader({ currentUser = null }: SiteHeaderProps) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const founderRank = currentUser?.founderRank ?? null;

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/");
      router.refresh();
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <header className="site-header sticky top-0 z-50 w-full border-b border-border bg-background">
      <div className="site-header-inner mx-auto flex h-14 w-full max-w-6xl items-center px-4 sm:px-6">
        <Link href="/" className="site-logo flex items-center gap-2">
          <TelosLogo size={28} priority />
          <span className="font-mono text-lg font-bold text-foreground">
            Telos 社区
          </span>
        </Link>

        <nav className="site-desktop-nav flex flex-1 items-center justify-center">
          <DesktopMenu />
        </nav>

        <div className="site-actions ml-auto flex items-center gap-2">
          <ThemeToggle />
          {currentUser ? (
            <>
              <NotificationBell />
              <Link
                href="/account"
                className="hidden items-center gap-2 rounded-md px-2 py-1 text-sm text-foreground hover:bg-secondary sm:flex"
              >
                <span className="max-w-[8rem] truncate font-medium">
                  {currentUser.displayName}
                </span>
                {currentUser.isEarlyMember && founderRank ? (
                  <EarlyMemberBadge size="xs" founderRank={founderRank} />
                ) : null}
                {currentUser.memberPlan ? (
                  <MemberPlanBadge planId={currentUser.memberPlan.id} size="xs" />
                ) : null}
              </Link>
              {currentUser.isAdmin ? (
                <Button asChild variant="outline" className="hidden sm:inline-flex">
                  <Link href="/admin">管理后台</Link>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                onClick={handleLogout}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? "退出中…" : "退出"}
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" className="hidden sm:inline-flex">
                <Link href="/login">登录</Link>
              </Button>
              <Button asChild>
                <Link href="/register">成为创始成员</Link>
              </Button>
            </>
          )}
          <div className="site-mobile-trigger">
            <MobileNav
              currentUser={currentUser}
              founderRank={founderRank}
              onLogout={handleLogout}
            />
          </div>
        </div>
      </div>
      {/* 老账号(邮箱验证码上线前注册)未绑定邮箱 -> 全站顶部提醒绑定 */}
      {currentUser && !currentUser.emailVerified && !currentUser.isAdmin ? (
        <EmailVerifyBanner email={currentUser.email} />
      ) : null}
    </header>
  );
}

function DesktopMenu() {
  return (
    <NavigationMenu>
      <NavigationMenuList>
        <NavigationMenuItem>
          <NavigationMenuTrigger>产品</NavigationMenuTrigger>
          <NavigationMenuContent>
            <div className="grid w-full md:w-4xl md:grid-cols-[1fr_.30fr]">
              <ul className="grid grow gap-4 p-4 md:grid-cols-3 md:border-r">
                {labLinks.slice(0, 3).map((link) => (
                  <li key={link.href}>
                    <NavGridCard link={link} />
                  </li>
                ))}
              </ul>
              <ul className="space-y-1 p-4">
                {labLinks.slice(3).map((link) => (
                  <li key={link.href}>
                    <NavSmallItem
                      item={link}
                      href={link.href}
                      className="gap-x-1"
                    />
                  </li>
                ))}
              </ul>
            </div>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuTrigger>社区</NavigationMenuTrigger>
          <NavigationMenuContent>
            <div className="grid w-full md:w-4xl md:grid-cols-[1fr_.40fr]">
              <ul className="grid grow grid-cols-2 gap-4 p-4 md:border-r">
                {companyLinks.slice(0, 2).map((link) => (
                  <li key={link.href}>
                    <NavGridCard link={link} className="min-h-36" />
                  </li>
                ))}
                <div className="col-span-2 grid grid-cols-3 gap-x-4">
                  {companyLinks.slice(2, 5).map((link) => (
                    <li key={link.href}>
                      <NavLargeItem href={link.href} link={link} />
                    </li>
                  ))}
                </div>
              </ul>
              <ul className="space-y-2 p-4">
                {companyLinks.slice(5, 10).map((link) => (
                  <li key={link.href}>
                    <NavLargeItem href={link.href} link={link} />
                  </li>
                ))}
              </ul>
            </div>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink className="cursor-pointer" href="/models">
            模型广场
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink className="cursor-pointer" href="/about">
            关于我们
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}

function MobileNav({
  currentUser,
  founderRank,
  onLogout,
}: {
  currentUser: PublicUserProfile | null;
  founderRank: number | null;
  onLogout: () => void;
}) {
  const sections = [
    {
      id: "product",
      name: "产品",
      list: labLinks,
    },
    {
      id: "company",
      name: "社区",
      list: companyLinks,
    },
  ];

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="rounded-full"
          aria-label="打开菜单"
        >
          <MenuIcon className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        className="bg-background/95 supports-[backdrop-filter]:bg-background/80 w-full gap-0 backdrop-blur-lg"
        showClose={false}
      >
        <div className="flex h-14 items-center justify-between border-b px-4">
          <div className="flex items-center gap-2">
            <TelosLogo size={24} />
            <span className="font-mono font-bold">Telos 社区</span>
          </div>
          <SheetClose asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="rounded-full"
              aria-label="关闭菜单"
            >
              <XIcon className="size-5" />
            </Button>
          </SheetClose>
        </div>
        <div className="grid gap-y-2 overflow-y-auto px-4 pt-5 pb-12">
          {currentUser ? (
            <div className="mb-3 rounded-lg border border-border bg-secondary p-3">
              <p className="font-medium text-foreground">
                {currentUser.displayName}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{currentUser.email}</p>
              {currentUser.isEarlyMember && founderRank ? (
                <EarlyMemberBadge
                  size="xs"
                  founderRank={founderRank}
                  className="mt-2"
                />
              ) : null}
              {currentUser.memberPlan ? (
                <MemberPlanBadge
                  planId={currentUser.memberPlan.id}
                  size="xs"
                  className="mt-2"
                />
              ) : null}
            </div>
          ) : null}

          <Accordion type="single" collapsible>
            {sections.map((section) => (
              <AccordionItem key={section.id} value={section.id}>
                <AccordionTrigger className="hover:no-underline">
                  {section.name}
                </AccordionTrigger>
                <AccordionContent className="space-y-1">
                  <ul className="grid gap-1">
                    {section.list.map((link) => (
                      <li key={link.href}>
                        <SheetClose asChild>
                          <NavItemMobile item={link} href={link.href} />
                        </SheetClose>
                      </li>
                    ))}
                  </ul>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>

          <SheetClose asChild>
            <a
              href="/about"
              className="rounded-sm px-2 py-3 text-sm font-medium hover:bg-accent"
            >
              关于我们
            </a>
          </SheetClose>

          <SheetClose asChild>
            <Link
              href="/models"
              className="rounded-sm px-2 py-3 text-sm font-medium hover:bg-accent"
            >
              模型广场
            </Link>
          </SheetClose>

          {currentUser ? (
            <>
              <SheetClose asChild>
                <Link
                  href="/account"
                  className="rounded-sm px-2 py-3 text-sm font-medium hover:bg-accent"
                >
                  个人中心
                </Link>
              </SheetClose>
              {currentUser.isAdmin ? (
                <SheetClose asChild>
                  <Link
                    href="/admin"
                    className="rounded-sm px-2 py-3 text-sm font-medium hover:bg-accent"
                  >
                    管理后台
                  </Link>
                </SheetClose>
              ) : null}
              <Button type="button" variant="outline" onClick={onLogout}>
                退出登录
              </Button>
            </>
          ) : (
            <>
              <SheetClose asChild>
                <Link
                  href="/login"
                  className="rounded-sm px-2 py-3 text-sm font-medium hover:bg-accent"
                >
                  登录
                </Link>
              </SheetClose>
              <SheetClose asChild>
                <Link
                  href="/register"
                  className="rounded-sm px-2 py-3 text-sm font-medium hover:bg-accent"
                >
                  成为创始成员
                </Link>
              </SheetClose>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
