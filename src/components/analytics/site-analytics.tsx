"use client";

import { Suspense, type ReactNode } from "react";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { PostHogProvider } from "@/components/analytics/posthog-provider";

/**
 * Site-wide analytics. Wrapped so missing env keys / SSR never break the page.
 */
export function SiteAnalytics({ children }: { children?: ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <PostHogProvider>{children ?? null}</PostHogProvider>
      </Suspense>
      <Analytics />
      <SpeedInsights />
    </>
  );
}
