import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Dependency-free SVG charts for the dashboard. Responsive via viewBox; colors
 * come from Tailwind classes on the wrapper (violet accent by default).
 */

export type SeriesPoint = { label: string; value: number };

/**
 * Smooth-ish area/line chart. Renders a filled area + top stroke + last-point
 * dot. Scales to its container width; fixed logical viewBox.
 */
export function AreaChart({
  data,
  height = 160,
  className,
}: {
  data: SeriesPoint[];
  height?: number;
  className?: string;
}) {
  const width = 640; // logical units; scales to container
  const padding = { top: 12, right: 8, bottom: 22, left: 8 };
  const innerW = width - padding.left - padding.right;
  const innerH = height - padding.top - padding.bottom;

  const max = Math.max(1, ...data.map((d) => d.value));
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
  const points = data.map((d, i) => {
    const x = padding.left + stepX * i;
    const y = padding.top + innerH - (d.value / max) * innerH;
    return { x, y, ...d };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    points.length > 0
      ? `${linePath} L${points[points.length - 1].x.toFixed(1)},${(
          padding.top + innerH
        ).toFixed(1)} L${points[0].x.toFixed(1)},${(padding.top + innerH).toFixed(
          1,
        )} Z`
      : "";

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn("h-40 w-full text-violet-500", className)}
      role="img"
      aria-label="趋势图"
    >
      <defs>
        <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {areaPath ? <path d={areaPath} fill="url(#areaFill)" /> : null}
      {linePath ? (
        <path
          d={linePath}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {points.length > 0 ? (
        <circle
          cx={points[points.length - 1].x}
          cy={points[points.length - 1].y}
          r="3.5"
          fill="currentColor"
        />
      ) : null}
      {points.map((p) => (
        <text
          key={p.label}
          x={p.x}
          y={height - 6}
          textAnchor="middle"
          className="fill-neutral-400 text-[9px]"
          style={{ fontSize: 9 }}
        >
          {p.label}
        </text>
      ))}
    </svg>
  );
}

/**
 * Horizontal bar list for "top N" breakdowns (paths, countries, models…).
 * Each row shows a label, a proportional bar, and the value.
 */
export function BarList({
  data,
  valueFormatter = (value) => String(value),
  emptyText = "暂无数据",
  className,
}: {
  data: SeriesPoint[];
  valueFormatter?: (value: number) => string;
  emptyText?: string;
  className?: string;
}) {
  if (data.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {emptyText}
      </p>
    );
  }
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className={cn("space-y-2", className)}>
      {data.map((item) => (
        <div key={item.label} className="flex items-center gap-3">
          <div className="relative h-7 flex-1 overflow-hidden rounded-md bg-neutral-100">
            <div
              className="absolute inset-y-0 left-0 rounded-md bg-violet-100"
              style={{ width: `${Math.max(4, (item.value / max) * 100)}%` }}
            />
            <span className="absolute inset-y-0 left-2.5 flex items-center text-xs font-medium text-neutral-700">
              {item.label}
            </span>
          </div>
          <span className="w-16 shrink-0 text-right text-xs font-semibold tabular-nums text-neutral-900">
            {valueFormatter(item.value)}
          </span>
        </div>
      ))}
    </div>
  );
}
