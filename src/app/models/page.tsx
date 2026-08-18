import type { Metadata } from "next";
import Link from "next/link";
import SiteHeader from "@/components/site-header";
import { FooterTapedDesign } from "@/components/ui/footer-taped-design";
import { SupportedModelsGrid } from "@/components/models/supported-models-grid";
import { IntelligenceLeaderboard } from "@/components/models/intelligence-leaderboard";
import { getCurrentUser } from "@/lib/auth";
import { getModelCards, withPricingBreakdown } from "@/lib/models-view";

export const metadata: Metadata = {
  title: "模型广场 · Telos",
  description: "Telos 免费 API 支持的模型，含实时状态与价格。",
};

export default async function ModelsPage() {
  const [currentUser, models] = await Promise.all([
    getCurrentUser(),
    getModelCards({ enabledOnly: true }),
  ]);
  // 首屏即带完整价格构成(基准 × 平台倍率 × 账号倍率),与 30s 轮询同构。
  // 倍率数值仅管理员可见,普通用户只拿到自己的实价。
  const modelsWithPricing = await withPricingBreakdown(
    models,
    currentUser?.id ?? null,
    currentUser?.isAdmin ?? false,
  );

  return (
    <div className="flex min-h-svh w-full flex-col bg-background">
      <SiteHeader currentUser={currentUser} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-12 sm:px-8 sm:py-16">
        <div className="max-w-2xl">
          <p className="text-sm font-medium tracking-[0.16em] text-muted-foreground">
            模型广场
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            支持的模型
          </h1>
          <p className="mt-3 text-sm leading-7 text-muted-foreground sm:text-base">
            Telos 免费 API 已接入以下模型，卡片显示实时状态与延迟。用
            {" "}
            <Link href="/account" className="font-medium text-foreground underline">
              个人中心
            </Link>{" "}
            创建密钥即可在 Claude Code / OpenAI 兼容工具中调用。
          </p>
        </div>

        <div className="mt-12 grid gap-10 lg:grid-cols-[5fr_7fr]">
          <section>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                全球智能排行榜 · Top 20
              </h2>
              <p className="hidden text-xs text-muted-foreground xl:block">
                第三方实时基准，每小时更新
              </p>
            </div>
            <IntelligenceLeaderboard />
          </section>

          <section>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 className="text-xl font-semibold tracking-tight text-foreground">
                本站接入模型
              </h2>
              <p className="hidden text-xs text-muted-foreground xl:block">
                实时状态与延迟
              </p>
            </div>
            <SupportedModelsGrid
              initialModels={modelsWithPricing}
              gridClassName="grid gap-4 xl:grid-cols-2"
            />
          </section>
        </div>
      </main>

      <FooterTapedDesign />
    </div>
  );
}
