import type { Metadata } from "next";
import Link from "next/link";
import SiteHeader from "@/components/site-header";
import { EarlyMemberBadge } from "@/components/early-member-badge";
import { FooterTapedDesign } from "@/components/ui/footer-taped-design";
import { ApiKeysPanel } from "@/components/account/api-keys-panel";
import { SupportedModelsGrid } from "@/components/models/supported-models-grid";
import { getCurrentUser } from "@/lib/auth";
import { getModelCards } from "@/lib/models-view";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";

export const metadata: Metadata = {
  title: "个人中心 · Telos",
  description: "查看你的社区身份、免费 API 密钥与额度",
};

export default async function AccountPage() {
  const currentUser = await getCurrentUser();
  const founderRank = currentUser?.founderRank ?? null;
  const models = currentUser ? await getModelCards({ enabledOnly: true }) : [];

  return (
    <div className="flex min-h-svh w-full flex-col bg-white">
      <SiteHeader currentUser={currentUser} />

      {!currentUser ? (
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-6 py-12 sm:px-8 sm:py-16 lg:py-20 min-h-[calc(100svh-3.5rem)]">
          <section className="flex flex-1 flex-col justify-center space-y-8 py-10">
            <div className="space-y-3">
              <p className="text-sm tracking-[0.16em] text-neutral-400">
                个人中心
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">
                账号
              </h1>
              <p className="max-w-xl text-base leading-7 text-neutral-500">
                浏览无需登录。登录后可在此查看昵称、邮箱、创始成员身份，以及免费
                API 密钥与额度。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-sm">
              <Link
                href="/"
                className="font-medium text-neutral-900 underline-offset-4 hover:underline"
              >
                继续浏览
              </Link>
              <Link
                href="/login"
                className="font-medium text-neutral-500 underline-offset-4 hover:text-neutral-900 hover:underline"
              >
                登录
              </Link>
              <Link
                href="/register"
                className="font-medium text-neutral-900 underline-offset-4 hover:underline"
              >
                成为创始成员
              </Link>
            </div>
          </section>
        </main>
      ) : (
        <>
          <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12 sm:px-8 sm:py-16">
            {/* Identity header */}
            <section className="space-y-4">
              <p className="text-sm tracking-[0.16em] text-neutral-400">
                个人中心
              </p>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">
                  {currentUser.displayName}
                </h1>
                {currentUser.isEarlyMember && founderRank ? (
                  <EarlyMemberBadge size="md" founderRank={founderRank} />
                ) : null}
              </div>
              <p className="text-base text-neutral-500">{currentUser.email}</p>
              <div className="grid max-w-3xl gap-8 pt-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <p className="text-sm text-neutral-400">社区身份</p>
                  <p className="text-lg font-medium text-neutral-900">
                    {currentUser.isEarlyMember && founderRank
                      ? formatFounderBadgeTitle(founderRank)
                      : "普通成员"}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm text-neutral-400">加入时间</p>
                  <p className="text-lg font-medium text-neutral-900">
                    {new Date(currentUser.createdAt).toLocaleString("zh-CN")}
                  </p>
                </div>
              </div>
            </section>

            {/* API keys + quota */}
            <div className="mt-14">
              <ApiKeysPanel />
            </div>

            {/* Supported models */}
            <section className="mt-14">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-neutral-900">
                    支持的模型
                  </h2>
                  <p className="mt-1 text-sm text-neutral-500">
                    复制模型 ID，配合上面的密钥即可调用。
                  </p>
                </div>
                <Link
                  href="/models"
                  className="shrink-0 text-sm font-medium text-violet-600 hover:text-violet-700"
                >
                  查看全部 →
                </Link>
              </div>
              <div className="mt-6">
                <SupportedModelsGrid initialModels={models} />
              </div>
            </section>
          </main>

          <FooterTapedDesign />
        </>
      )}
    </div>
  );
}
