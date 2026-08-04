"use client";

import Image from "next/image";
import type { AiBrandId } from "@/data/ai-map-logos";
import { aiLogoAssets } from "@/data/ai-logo-assets";
import { cn } from "@/lib/utils";

type AiBrandMarkProps = {
  brandId: AiBrandId;
  className?: string;
};

export function AiBrandMark({ brandId, className }: AiBrandMarkProps) {
  const asset = aiLogoAssets[brandId];

  if (!asset) {
    return (
      <span
        className={cn(
          "flex size-full items-center justify-center rounded-full border border-white bg-neutral-800 text-[10px] font-bold text-white shadow-sm",
          className,
        )}
      >
        AI
      </span>
    );
  }

  return (
    <span
      className={cn(
        "relative flex size-full items-center justify-center overflow-hidden rounded-full border shadow-[0_4px_14px_rgba(15,23,42,0.14)]",
        asset.darkShell
          ? "border-neutral-700 bg-neutral-900"
          : "border-white/90 bg-white",
        className,
      )}
      title={asset.title}
    >
      <span className="relative size-[68%]">
        <Image
          src={asset.src}
          alt={asset.title}
          fill
          sizes="36px"
          className="object-contain"
          unoptimized
        />
      </span>
    </span>
  );
}
