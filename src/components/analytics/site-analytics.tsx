"use client";

import { Suspense } from "react";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { PostHogProvider } from "@/components/analytics/posthog-provider";

export function SiteAnalytics() {
  return (
    <>
      <Suspense fallback={null}>
        <PostHogProvider>{null}</PostHogProvider>
      </Suspense>
      <Analytics />
      <SpeedInsights />
    </>
  );
}
