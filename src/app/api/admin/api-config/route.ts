import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/auth";
import {
  getModelConfigs,
  getUpstreamConfig,
  getDefaultQuotaCredits,
  setModelConfigs,
  setUpstreamConfig,
  setDefaultQuotaCredits,
  setPriceMultiplier,
  syncModelsFromUpstream,
} from "@/lib/api-config-store";
import { readJsonBody, BODY_LIMITS } from "@/lib/request-body";
import type { ModelConfig } from "@/data/api-models";

export const runtime = "nodejs";

/**
 * GET   -> current upstream config + model catalog + default quota + multiplier
 * POST  -> save any subset of { upstream, models, defaultQuota }
 * PUT   -> sync catalog from upstream /v1/models (append/prune)
 * PATCH -> set the platform price multiplier and re-price the whole catalog
 */
export async function GET() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const [upstream, models, defaultQuota] = await Promise.all([
    getUpstreamConfig(),
    getModelConfigs(),
    getDefaultQuotaCredits(),
  ]);

  // Never return the upstream API key to the browser; expose only whether one
  // is configured so the admin UI can show status without leaking the secret.
  return NextResponse.json({
    upstream: {
      baseUrl: upstream.baseUrl,
      apiKeyConfigured: Boolean(upstream.apiKey),
    },
    models,
    defaultQuota,
  });
}

export async function POST(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.admin);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as {
    upstream?: { baseUrl?: string; apiKey?: string };
    models?: ModelConfig[];
    defaultQuota?: number;
  };

  try {
    if (body.upstream) {
      await setUpstreamConfig({
        baseUrl: body.upstream.baseUrl ?? "",
        apiKey: body.upstream.apiKey ?? "",
      });
    }
    if (Array.isArray(body.models)) {
      await setModelConfigs(body.models);
    }
    if (typeof body.defaultQuota === "number") {
      await setDefaultQuotaCredits(body.defaultQuota);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[admin/api-config] POST failed", error);
    return NextResponse.json({ error: "保存失败" }, { status: 500 });
  }
}

export async function PUT() {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  try {
    const { added, removed, total, models } = await syncModelsFromUpstream();
    return NextResponse.json({ ok: true, added, removed, total, models });
  } catch (error) {
    console.error("[admin/api-config] PUT (sync) failed", error);
    const message =
      error instanceof Error && error.message === "UPSTREAM_NOT_CONFIGURED"
        ? "上游未配置，无法同步"
        : "同步上游模型失败";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function PATCH(request: Request) {
  const admin = await requireAdminUser();
  if (!admin) {
    return NextResponse.json({ error: "无权限" }, { status: 403 });
  }

  const bodyResult = await readJsonBody(request, BODY_LIMITS.standard);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.body as {
    priceMultiplier?: number;
  };

  const requested = body.priceMultiplier;
  if (typeof requested !== "number" || !Number.isFinite(requested) || requested <= 0) {
    return NextResponse.json(
      { error: "倍率必须是大于 0 的数字" },
      { status: 400 },
    );
  }
  // Clamp to a sane range so a typo can't set absurd prices.
  const clamped = Math.min(requested, 100);

  try {
    const { multiplier, models } = await setPriceMultiplier(clamped);
    return NextResponse.json({ ok: true, multiplier, models });
  } catch (error) {
    console.error("[admin/api-config] PATCH (multiplier) failed", error);
    return NextResponse.json({ error: "设置倍率失败" }, { status: 500 });
  }
}
