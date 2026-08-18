import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import { getModelConfig } from "@/lib/api-config-store";
import { estimateMaxCost } from "@/lib/pricing";
import { reserveCredits } from "@/lib/quota-store";
import { getAccountRate } from "@/lib/usage-rate-store";
import { proxyAndMeter } from "@/lib/upstream-proxy";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * 在线调试沙盒:管理员选模型 + 输入 prompt,走真实转发管线(含计费与审计,
 * 计入管理员自己的账号,keyPrefix 标记为 "playground"),SSE 流式透回。
 * 用于改价/改上游后 3 秒验证"模型通不通、计费准不准"。
 *
 * POST { modelId, prompt } -> SSE stream (OpenAI chat/completions 格式)
 */
export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as { modelId?: string; prompt?: string };
  const modelId = typeof body.modelId === "string" ? body.modelId.trim() : "";
  const prompt =
    typeof body.prompt === "string" && body.prompt.trim()
      ? body.prompt.trim()
      : "用一句话介绍你自己";
  if (!modelId) {
    return NextResponse.json({ error: "缺少 modelId" }, { status: 400 });
  }

  const model = await getModelConfig(modelId);
  if (!model) {
    return NextResponse.json({ error: "模型不存在" }, { status: 404 });
  }
  if (!model.enabled) {
    return NextResponse.json({ error: "该模型已停用" }, { status: 400 });
  }

  const proxyBody: Record<string, unknown> = {
    model: model.id,
    max_tokens: 1024,
    messages: [{ role: "user", content: prompt }],
    stream: true,
  };
  const hold = estimateMaxCost(model, proxyBody);
  await reserveCredits(admin.id, hold);
  const usageRate = await getAccountRate(admin.id);

  return proxyAndMeter({
    endpoint: "openai",
    userId: admin.id,
    keyId: "playground",
    keyPrefix: "playground",
    ip: "127.0.0.1",
    model,
    body: proxyBody,
    stream: true,
    incomingHeaders: new Headers(),
    reservedCredits: hold,
    usageRate,
  });
}
