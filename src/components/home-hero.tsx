"use client";

import { useMemo } from "react";
import Link from "next/link";
import type { CommunityStatView } from "@/lib/community";
import type { PublicUserProfile } from "@/lib/user-store";
import { Button } from "@/components/ui/button";
import {
  WorldMap,
  buildConnectionsFromLogoIds,
} from "@/components/ui/world-map";
import {
  aiLogoConnections,
  aiLogoMarkers,
} from "@/data/ai-map-logos";

type HomeHeroProps = {
  currentUser?: PublicUserProfile | null;
  stats?: CommunityStatView[];
};

export function HomeHero({ currentUser = null }: HomeHeroProps = {}) {
  const mapConnections = useMemo(
    () => buildConnectionsFromLogoIds(aiLogoMarkers, aiLogoConnections),
    [],
  );

  const logoMarkers = useMemo(
    () =>
      aiLogoMarkers.map((marker) => ({
        id: marker.id,
        brandId: marker.brandId,
        name: marker.name,
        country: marker.country,
        city: marker.city,
        lat: marker.lat,
        lng: marker.lng,
      })),
    [],
  );

  return (
    <section
      className="relative isolate overflow-hidden border-b border-neutral-200 bg-white"
      aria-label="全球 AI 机构地图"
    >
      <div className="mx-auto flex min-h-[min(68svh,720px)] w-full max-w-6xl flex-col justify-center px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
        <div className="mx-auto w-full max-w-3xl text-center">
          <p className="font-mono text-[11px] tracking-[0.2em] text-neutral-400">
            免费 API · 全球大模型
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl lg:text-5xl">
            一个入口，用遍全球大模型
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-neutral-500 sm:text-base">
            Claude、GPT、Gemini、DeepSeek、通义、Kimi……
            在 Telos 创建密钥即可免费调用，直连 Claude Code 与 OpenAI 兼容工具。
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {currentUser ? (
              <Button
                asChild
                className="bg-[#5B5CF0] text-white shadow-sm transition hover:bg-[#4a4bdf]"
              >
                <Link href="/account">进入个人中心 · 取密钥</Link>
              </Button>
            ) : (
              <Button
                asChild
                className="bg-[#5B5CF0] text-white shadow-sm transition hover:bg-[#4a4bdf]"
              >
                <Link href="/register">免费开始 · 成为创始成员</Link>
              </Button>
            )}
            <Button asChild variant="outline">
              <Link href="/models">查看支持的模型</Link>
            </Button>
          </div>
        </div>

        <div className="relative mx-auto mt-8 w-full max-w-5xl sm:mt-10">
          <WorldMap
            lineColor="#0ea5e9"
            dotColor="#cbd5e1"
            connections={mapConnections}
            logoMarkers={logoMarkers}
          />
        </div>

        <div className="mx-auto mt-6 flex max-w-3xl flex-wrap items-center justify-center gap-2">
          {[
            "注册即送免费额度",
            "Anthropic + OpenAI 双格式",
            "直连 Claude Code",
            "全球 20+ 模型",
          ].map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[11px] text-neutral-500"
            >
              {tag}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
