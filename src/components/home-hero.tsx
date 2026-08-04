"use client";

import { useMemo } from "react";
import type { CommunityStatView } from "@/lib/community";
import type { PublicUserProfile } from "@/lib/user-store";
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

export function HomeHero(_props: HomeHeroProps = {}) {
  void _props;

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
          <p className="font-mono text-[11px] tracking-[0.2em] text-neutral-400 uppercase">
            Foundation Models
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl lg:text-5xl">
            全球大模型{" "}
            <span className="bg-gradient-to-b from-neutral-900 to-neutral-400 bg-clip-text text-transparent">
              品牌
            </span>
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-neutral-500 sm:text-base">
            仅展示训练/发布基础模型的实验室与品牌（GPT、Claude、Gemini、Llama、DeepSeek、Qwen
            等），不含应用产品与云平台。
          </p>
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
            "美国 6",
            "中国 14",
            "英国 / 法国",
            "加拿大 / 以色列",
            "韩国 / 日本 / 阿联酋",
          ].map((countryName) => (
            <span
              key={countryName}
              className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[11px] text-neutral-500"
            >
              {countryName}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
