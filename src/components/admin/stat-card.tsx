import * as React from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

/**
 * Dashboard KPI tile: label, big value, optional icon and sub/delta line.
 * Shared by the overview and API-audit pages so all stat tiles match.
 */
export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent = "violet",
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  accent?: "violet" | "emerald" | "sky" | "amber" | "neutral";
}) {
  const accentClass = {
    violet: "bg-violet-50 text-violet-600",
    emerald: "bg-emerald-50 text-emerald-600",
    sky: "bg-sky-50 text-sky-600",
    amber: "bg-amber-50 text-amber-600",
    neutral: "bg-neutral-100 text-neutral-600",
  }[accent];

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums">
            {value}
          </p>
          {sub ? (
            <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p>
          ) : null}
        </div>
        {Icon ? (
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-lg",
              accentClass,
            )}
          >
            <Icon className="size-4.5" />
          </span>
        ) : null}
      </div>
    </Card>
  );
}
