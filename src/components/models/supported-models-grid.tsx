"use client";

import { useEffect, useState } from "react";
import { ModelCard, type ModelCardData } from "@/components/models/model-card";

/**
 * Client grid that renders model cards and refreshes live status every 30s
 * (health is cached server-side; this just re-reads the cache).
 */
export function SupportedModelsGrid({
  initialModels,
  gridClassName = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3",
}: {
  initialModels?: ModelCardData[];
  /** Override the grid layout classes, e.g. for narrower sidebar columns. */
  gridClassName?: string;
}) {
  const [models, setModels] = useState<ModelCardData[]>(initialModels ?? []);
  const [isLoading, setIsLoading] = useState(!initialModels);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/models", { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { models: ModelCardData[] };
        if (!cancelled && Array.isArray(data.models)) {
          setModels(data.models);
        }
      } catch {
        // keep last known models on transient failure
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (isLoading && models.length === 0) {
    return (
      <div className={gridClassName}>
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className="h-40 animate-pulse rounded-2xl border border-border bg-secondary"
          />
        ))}
      </div>
    );
  }

  if (models.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
        暂无可用模型，请稍后再来。
      </div>
    );
  }

  return (
    <div className={gridClassName}>
      {models.map((model) => (
        <ModelCard key={model.id} model={model} />
      ))}
    </div>
  );
}
