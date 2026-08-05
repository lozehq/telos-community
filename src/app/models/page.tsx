import type { Metadata } from "next";
import Link from "next/link";
import SiteHeader from "@/components/site-header";
import { FooterTapedDesign } from "@/components/ui/footer-taped-design";
import { SupportedModelsGrid } from "@/components/models/supported-models-grid";
import { getCurrentUser } from "@/lib/auth";
import { getModelCards } from "@/lib/models-view";

export const metadata: Metadata = {
  title: "模型广场 · Telos",
  description: "Telos 免费 API 支持的模型，含实时状态与价格。",
};

export default async function ModelsPage() {
  const [currentUser, models] = await Promise.all([
    getCurrentUser(),
    getModelCards({ enabledOnly: true }),
  ]);

  return (
    <div className="flex min-h-svh w-full flex-col bg-white">
      <SiteHeader currentUser={currentUser} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12 sm:px-8 sm:py-16">
        <div className="max-w-2xl">
          <p className="text-sm font-medium tracking-[0.16em] text-neutral-400">
            模型广场
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl">
            支持的模型
          </h1>
          <p className="mt-3 text-sm leading-7 text-neutral-500 sm:text-base">
            Telos 免费 API 已接入以下模型，卡片显示实时状态与延迟。用
            {" "}
            <Link href="/account" className="font-medium text-neutral-900 underline">
              个人中心
            </Link>{" "}
            创建密钥即可在 Claude Code / OpenAI 兼容工具中调用。
          </p>
        </div>

        <div className="mt-10">
          <SupportedModelsGrid initialModels={models} />
        </div>
      </main>

      <FooterTapedDesign />
    </div>
  );
}
