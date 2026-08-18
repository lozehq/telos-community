import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import SiteHeader from "@/components/site-header";
import { EarlyMemberBadge } from "@/components/early-member-badge";
import { MemberPlanBadge } from "@/components/member-plan-badge";
import { FooterTapedDesign } from "@/components/ui/footer-taped-design";
import { AccountDashboard } from "@/components/account/account-dashboard";
import { getCurrentUser } from "@/lib/auth";
import { getDisplayNameInitial } from "@/lib/user-store";

export const metadata: Metadata = {
  title: "个人中心 · Telos",
  description: "查看你的社区身份、免费 API 密钥与额度",
};

export default async function AccountPage() {
  const currentUser = await getCurrentUser();
  const founderRank = currentUser?.founderRank ?? null;

  return (
    <div className="flex min-h-svh w-full flex-col bg-background">
      <SiteHeader currentUser={currentUser} />

      {!currentUser ? (
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-6 py-12 sm:px-8 sm:py-16 lg:py-20 min-h-[calc(100svh-3.5rem)]">
          <section className="flex flex-1 flex-col justify-center space-y-8 py-10">
            <div className="space-y-3">
              <p className="text-sm tracking-[0.16em] text-muted-foreground">
                个人中心
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                账号
              </h1>
              <p className="max-w-xl text-base leading-7 text-muted-foreground">
                浏览无需登录。登录后可在此查看昵称、邮箱、创始成员身份，以及免费
                API 密钥与额度。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-sm">
              <Link
                href="/"
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                继续浏览
              </Link>
              <Link
                href="/login"
                className="font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                登录
              </Link>
              <Link
                href="/register"
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                成为创始成员
              </Link>
            </div>
          </section>
        </main>
      ) : (
        <>
          <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10 sm:px-8 sm:py-12">
            {/* Compact identity header: avatar + name + badges + meta line */}
            <section className="flex flex-wrap items-center gap-4">
              <div
                aria-hidden
                className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xl font-semibold text-brand"
              >
                {getDisplayNameInitial(currentUser.displayName)}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                    {currentUser.displayName}
                  </h1>
                  {currentUser.isEarlyMember && founderRank ? (
                    <EarlyMemberBadge size="md" founderRank={founderRank} />
                  ) : null}
                  {currentUser.memberPlan ? (
                    <MemberPlanBadge
                      planId={currentUser.memberPlan.id}
                      size="sm"
                    />
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {currentUser.email}
                  <span className="mx-2 text-border">|</span>
                  {new Date(currentUser.createdAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })}{" "}
                  加入
                </p>
              </div>
            </section>

            {/* Quota + keys + usage, all fed by a single fetch round */}
            <div className="mt-8">
              <AccountDashboard />
            </div>

            {/* Plain text entry to the models plaza (no box) */}
            <Link
              href="/models"
              className="group mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-foreground underline-offset-4 hover:underline"
            >
              模型广场：查看全部模型、实时状态与价格
              <ArrowRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground" />
            </Link>
          </main>

          <FooterTapedDesign />
        </>
      )}
    </div>
  );
}
