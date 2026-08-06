import Image from "next/image";
import type { AiBrandId } from "@/data/ai-map-logos";
import { aiLogoAssets } from "@/data/ai-logo-assets";
import { aiLogoInlineSvg } from "@/data/ai-logo-inline";
import { cn } from "@/lib/utils";

type AiBrandMarkProps = {
  brandId: AiBrandId;
  className?: string;
};

/**
 * Brand logo chip. Renders the SVG INLINE (from a generated data module) so it
 * paints instantly with no per-icon network request and no white flash.
 * Falls back to next/image only if an inline SVG is missing.
 */
export function AiBrandMark({ brandId, className }: AiBrandMarkProps) {
  const asset = aiLogoAssets[brandId];
  const inlineSvg = aiLogoInlineSvg[brandId];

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
      {inlineSvg ? (
        <span
          aria-label={asset.title}
          role="img"
          className={cn(
            "flex size-[68%] items-center justify-center [&>svg]:h-full [&>svg]:w-full [&>svg]:object-contain",
            // Some brand marks (e.g. OpenAI) use fill="currentColor". Pin an
            // explicit foreground so they never inherit a surrounding text
            // color (e.g. white on the violet auth panel) and vanish.
            asset.darkShell ? "text-white" : "text-neutral-900",
          )}
          dangerouslySetInnerHTML={{ __html: inlineSvg }}
        />
      ) : (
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
      )}
    </span>
  );
}
