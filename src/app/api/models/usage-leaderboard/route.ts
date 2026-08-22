import { NextResponse } from "next/server";
import { getModelConfigs } from "@/lib/api-config-store";
import { getModelTokenLeaderboard } from "@/lib/quota-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/models/usage-leaderboard?days=7|30
 * 本站模型 token 消耗排行榜 —— 公开聚合数据(只含模型维度总量,不含任何
 * 用户信息)。趋势 = 本期 vs 上一等长窗口。
 */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const days = url.searchParams.get("days") === "30" ? 30 : 7;
    const models = (await getModelConfigs()).filter((model) => model.enabled);
    const entries = await getModelTokenLeaderboard(
      models.map((model) => model.id),
      days,
    );
    const byId = new Map(models.map((model) => [model.id, model]));
    return NextResponse.json({
      days,
      entries: entries.flatMap((entry, index) => {
        const model = byId.get(entry.modelId);
        // 条目都来自当前目录,理论上不会缺;防御性跳过(如下架模型的历史消耗)。
        if (!model) return [];
        return [
          {
            rank: index + 1,
            modelId: entry.modelId,
            label: model.label,
            brandId: model.brandId,
            provider: model.provider,
            tokens: entry.tokens,
            prevTokens: entry.prevTokens,
            trendPct: entry.trendPct,
          },
        ];
      }),
    });
  } catch (error) {
    console.error("[api/models/usage-leaderboard] failed", error);
    return NextResponse.json({ error: "获取失败" }, { status: 500 });
  }
}
