import type { ModelStatus } from "@/lib/model-health";
import { cn } from "@/lib/utils";

/**
 * Three-bar signal indicator (like a reception meter) colored by status.
 * up -> 3 green, degraded -> 2 amber, down -> 1 red, unknown -> gray.
 */
export function ModelStatusBars({
  status,
  className,
}: {
  status: ModelStatus;
  className?: string;
}) {
  const config: Record<
    ModelStatus,
    { active: number; color: string; label: string }
  > = {
    up: { active: 3, color: "bg-emerald-500", label: "正常" },
    degraded: { active: 2, color: "bg-amber-500", label: "偏慢" },
    down: { active: 1, color: "bg-red-500", label: "不可用" },
    unknown: { active: 0, color: "bg-neutral-300", label: "未知" },
  };
  const { active, color, label } = config[status];
  const heights = ["h-2", "h-3", "h-4"];

  return (
    <span
      className={cn("inline-flex items-end gap-0.5", className)}
      title={`状态：${label}`}
      aria-label={`状态：${label}`}
    >
      {heights.map((height, index) => (
        <span
          key={height}
          className={cn(
            "w-1 rounded-sm",
            height,
            index < active ? color : "bg-neutral-200",
          )}
        />
      ))}
    </span>
  );
}
