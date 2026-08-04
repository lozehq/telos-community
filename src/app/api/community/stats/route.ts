import { NextResponse } from "next/server";
import { getCommunityStats } from "@/lib/community";

export async function GET() {
  try {
    const stats = await getCommunityStats();
    return NextResponse.json({ stats });
  } catch (error) {
    console.error("list community stats failed", error);
    return NextResponse.json({ error: "获取社区数据失败" }, { status: 500 });
  }
}
