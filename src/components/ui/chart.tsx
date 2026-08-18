"use client";

import * as React from "react";
import {
  Area,
  AreaChart as RechartsAreaChart,
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";

/**
 * Thin themed wrappers around recharts. Colors come from the chart-* CSS
 * variables (see globals.css) so charts follow the active light/dark theme.
 * All charts are client-only and responsive via ResponsiveContainer.
 */

export type TimeSeriesPoint = {
  label: string;
  [seriesKey: string]: string | number;
};

export type SeriesDef = {
  key: string;
  label: string;
  /** Index into the chart-* palette. Defaults to position in the array. */
  colorIndex?: number;
};

function chartColor(index: number): string {
  const slot = (index % 5) + 1;
  return `var(--chart-${slot})`;
}

const tooltipStyle: React.CSSProperties = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  color: "var(--popover-foreground)",
  fontSize: 12,
  padding: "8px 10px",
};

const axisTickStyle = { fill: "var(--muted-foreground)", fontSize: 11 };

/**
 * Serializable formatter names. Charts are client components but are often
 * rendered from server components, which cannot receive function props — so
 * callers pass a name and we resolve it to a real formatter client-side.
 */
export type ChartFormatter = "number" | "compact" | "credits";

function resolveFormatter(kind: ChartFormatter): (value: number) => string {
  switch (kind) {
    case "compact":
      return (value) =>
        value >= 1_000_000
          ? `${(value / 1_000_000).toFixed(1)}M`
          : value >= 1_000
            ? `${(value / 1_000).toFixed(1)}k`
            : String(Math.round(value));
    case "credits":
      return (value) =>
        value >= 1
          ? value.toFixed(2)
          : value >= 0.01
            ? value.toFixed(3)
            : value.toFixed(5);
    case "number":
    default:
      return (value) =>
        new Intl.NumberFormat("en-US").format(Math.round(value));
  }
}

/** Multi-series area/line chart with grid + tooltip + optional legend. */
export function TrendChart({
  data,
  series,
  height = 240,
  showLegend,
  format = "number",
  className,
}: {
  data: TimeSeriesPoint[];
  series: SeriesDef[];
  height?: number;
  showLegend?: boolean;
  format?: ChartFormatter;
  className?: string;
}) {
  const valueFormatter = resolveFormatter(format);
  if (!data.length) {
    return (
      <div
        className={cn(
          "flex items-center justify-center text-sm text-muted-foreground",
          className,
        )}
        style={{ height }}
      >
        暂无数据
      </div>
    );
  }
  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            {series.map((s, i) => {
              const color = chartColor(s.colorIndex ?? i);
              return (
                <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              );
            })}
          </defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTickStyle} />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={axisTickStyle}
            width={44}
            tickFormatter={(v: number) => valueFormatter(v)}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            labelStyle={{ color: "var(--foreground)", marginBottom: 4 }}
            formatter={(value, name) => [
              valueFormatter(Number(value ?? 0)),
              series.find((s) => s.key === name)?.label ?? String(name),
            ]}
          />
          {showLegend ? (
            <Legend
              formatter={(value: string) =>
                series.find((s) => s.key === value)?.label ?? value
              }
            />
          ) : null}
          {series.map((s, i) => {
            const color = chartColor(s.colorIndex ?? i);
            return (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.key}
                stroke={color}
                strokeWidth={2}
                fill={`url(#grad-${s.key})`}
                fillOpacity={1}
              />
            );
          })}
        </RechartsAreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export type BreakdownItem = {
  name: string;
  value: number;
};

/** Horizontal bar list for composition / top-N breakdowns. */
export function BreakdownBars({
  data,
  height = 240,
  format = "number",
  className,
}: {
  data: BreakdownItem[];
  height?: number;
  format?: ChartFormatter;
  className?: string;
}) {
  const valueFormatter = resolveFormatter(format);
  if (!data.length) {
    return (
      <div
        className={cn(
          "flex items-center justify-center text-sm text-muted-foreground",
          className,
        )}
        style={{ height }}
      >
        暂无数据
      </div>
    );
  }
  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsBarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
        >
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false} />
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="name"
            tickLine={false}
            axisLine={false}
            width={110}
            tick={{ ...axisTickStyle, fill: "var(--foreground)" }}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(value) => [valueFormatter(Number(value ?? 0)), ""]}
            cursor={{ fill: "var(--accent)", opacity: 0.4 }}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={18}>
            {data.map((item, index) => (
              <Cell key={item.name} fill={chartColor(index)} />
            ))}
          </Bar>
        </RechartsBarChart>
      </ResponsiveContainer>
    </div>
  );
}
