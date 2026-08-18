import { NextResponse } from "next/server";
import { getModelCards, withPricingBreakdown } from "@/lib/models-view";
import { getCurrentUser } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public model catalog for the models plaza / supported-models grid.
 * Returns enabled models with pricing + live health + the full price
 * composition stack (vendor base × platform multiplier = listed price ×
 * the caller's account rate = their actual price; guests get no `yours`).
 */
export async function GET() {
  try {
    const [models, user] = await Promise.all([
      getModelCards({ enabledOnly: true }),
      getCurrentUser(),
    ]);
    const enriched = await withPricingBreakdown(
      models,
      user?.id ?? null,
      user?.isAdmin ?? false,
    );
    return NextResponse.json({ models: enriched });
  } catch (error) {
    console.error("[api/models] failed", error);
    return NextResponse.json({ error: "获取模型列表失败" }, { status: 500 });
  }
}
