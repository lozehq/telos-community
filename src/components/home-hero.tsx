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
      className="relative isolate overflow-hidden border-b border-border bg-card"
      aria-label="全球 AI 机构地图"
    >
      <div className="mx-auto flex min-h-[min(68svh,720px)] w-full max-w-6xl flex-col justify-center px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
        <div className="mx-auto w-full max-w-3xl text-center">
          <p className="font-mono text-[11px] tracking-[0.2em] text-muted-foreground">
            Telos · AI 社区
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
            汇聚全球智能，回到人的原点
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
            了解全球大模型，分享作品、讨论实践，以创始成员身份共建 Telos。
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
              className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground"
            >
              {countryName}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
