import Link from "next/link";
import { TelosLogo } from "@/components/telos-logo";
import { AiBrandMark } from "@/components/ui/ai-brand-mark";
import type { AiBrandId } from "@/data/ai-map-logos";

/**
 * Split "Founder Gate" auth layout shared by login + register.
 * Left: brand narrative panel (violet + dot texture + wave), matching the
 * site footer's visual language. Right: the form. Fully responsive — on small
 * screens only the form shows with a compact brand header.
 */

const BRAND_MARKS: AiBrandId[] = [
  "openai",
  "anthropic",
  "google",
  "deepseek",
  "zhipu",
  "alibaba",
  "moonshot",
  "meta",
];

function WaveLine({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 1440 24"
      preserveAspectRatio="none"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M0 12 C60 2, 120 22, 180 12 S300 2, 360 12 S480 22, 540 12 S660 2, 720 12 S840 22, 900 12 S1020 2, 1080 12 S1200 22, 1260 12 S1380 2, 1440 12"
        stroke="rgba(255,255,255,0.5)"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

type AuthShellProps = {
  eyebrow: string;
  title: string;
  description: string;
  bullets: string[];
  formTitle: string;
  formSubtitle: string;
  children: React.ReactNode;
};

export function AuthShell({
  eyebrow,
  title,
  description,
  bullets,
  formTitle,
  formSubtitle,
  children,
}: AuthShellProps) {
  return (
    <div className="grid min-h-svh w-full lg:grid-cols-[1.05fr_0.95fr]">
      {/* Left — brand narrative (desktop only) */}
      <aside className="relative hidden overflow-hidden bg-[#5B5CF0] text-white lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        {/* dot texture (same recipe as footer) */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 18% 22%, #fff 0.7px, transparent 0.8px), radial-gradient(circle at 78% 62%, #fff 0.6px, transparent 0.7px)",
            backgroundSize: "20px 20px, 26px 26px",
          }}
          aria-hidden="true"
        />
        {/* soft glow bottom-right for depth */}
        <div
          className="pointer-events-none absolute -bottom-24 -right-24 size-96 rounded-full"
          style={{
            background:
              "radial-gradient(circle, rgba(255,255,255,0.22), transparent 70%)",
          }}
          aria-hidden="true"
        />

        <div className="relative">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <TelosLogo size={34} className="rounded-lg ring-1 ring-white/25" />
            <span className="font-mono text-lg font-bold tracking-tight">
              Telos 社区
            </span>
          </Link>
        </div>

        <div className="relative max-w-md">
          <p className="text-xs font-medium tracking-[0.22em] text-white/70 uppercase">
            {eyebrow}
          </p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight tracking-tight xl:text-[2.75rem]">
            {title}
          </h1>
          <p className="mt-4 text-[15px] leading-7 text-white/80">
            {description}
          </p>

          <ul className="mt-8 space-y-3">
            {bullets.map((bullet) => (
              <li key={bullet} className="flex items-start gap-3 text-sm text-white/85">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-card/80" />
                {bullet}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          <WaveLine className="mb-6 h-4 w-full" />
          <p className="mb-3 text-[11px] tracking-wide text-white/60 uppercase">
            已接入的模型品牌
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            {BRAND_MARKS.map((brandId) => (
              <span key={brandId} className="size-9">
                <AiBrandMark brandId={brandId} />
              </span>
            ))}
          </div>
          <p className="mt-8 text-xs text-white/55">
            一切智能，以人为终点。
          </p>
        </div>
      </aside>

      {/* Right — form */}
      <main className="relative flex items-center justify-center bg-card px-6 py-12 sm:px-10">
        {/* faint grid so the plain side still has texture */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.5]"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(0,0,0,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,0.03) 1px, transparent 1px)",
            backgroundSize: "32px 32px",
            maskImage:
              "radial-gradient(ellipse at center, black 40%, transparent 78%)",
            WebkitMaskImage:
              "radial-gradient(ellipse at center, black 40%, transparent 78%)",
          }}
          aria-hidden="true"
        />

        <div className="relative w-full max-w-sm">
          {/* mobile brand header */}
          <Link
            href="/"
            className="mb-8 inline-flex items-center gap-2 lg:hidden"
          >
            <TelosLogo size={28} className="rounded-md" />
            <span className="font-mono text-lg font-bold text-foreground">
              Telos
            </span>
          </Link>

          <div className="mb-7">
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
              {formTitle}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">{formSubtitle}</p>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}
