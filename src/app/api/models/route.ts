import { NextResponse } from "next/server";
import { getModelCards } from "@/lib/models-view";

export const runtime = "nodejs";

/**
 * Public model catalog for the models plaza / supported-models grid.
 * Returns enabled models with pricing + live health.
 */
export async function GET() {
  try {
    const models = await getModelCards({ enabledOnly: true });
    return NextResponse.json({ models });
  } catch (error) {
    console.error("[api/models] failed", error);
    return NextResponse.json({ error: "获取模型列表失败" }, { status: 500 });
  }
}
