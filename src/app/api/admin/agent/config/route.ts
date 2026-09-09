import { NextResponse } from "next/server";
import {
  getWatchConfig,
  getWatchLastRun,
  setWatchConfig,
} from "@/lib/agent/watch";
import { watchConfigSchema } from "@/lib/agent/watch-config";
import { getEnabledModelConfigs } from "@/lib/api-config-store";
import { requireAdminUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * 悬浮 AI 助手的配置接口(仅管理员)。
 * GET  → { models, watch: { config, lastRun } }(模型列表 + 监控配置与最近检查)
 * POST → 保存监控配置(zod 校验)
 */
export async function GET() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const [models, config, lastRun] = await Promise.all([
    getEnabledModelConfigs(),
    getWatchConfig(),
    getWatchLastRun(),
  ]);

  return NextResponse.json({
    models: models.map((model) => ({
      id: model.id,
      label: model.label,
      contextWindow: model.contextWindow,
    })),
    watch: { config, lastRun },
  });
}

export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "请求体不是合法 JSON" },
      { status: 400 },
    );
  }

  const parsed = watchConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "参数校验失败",
        issues: parsed.error.issues.map(
          (issue) => `${issue.path.join(".")}: ${issue.message}`,
        ),
      },
      { status: 400 },
    );
  }

  const config = await setWatchConfig(parsed.data);
  return NextResponse.json({ ok: true, config });
}
