"use client";

import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "@/lib/utils";

/**
 * AI 助手回答的富渲染:Markdown(表格/列表/代码)+ chart 数据块 → recharts 图表。
 * 模型按 system prompt 约定输出 ```chart JSON,这里解析并画成柱状/折线图。
 */

/* ------------------------------------------------------------------------ */
/* 图表                                                                      */
/* ------------------------------------------------------------------------ */

type ChartSpec = {
  type: "bar" | "line";
  title?: string;
  unit?: string;
  data: Array<{ label: string; value: number }>;
};

function isChartSpec(value: unknown): value is ChartSpec {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ChartSpec>;
  if (candidate.type !== "bar" && candidate.type !== "line") return false;
  if (!Array.isArray(candidate.data)) return false;
  return candidate.data.every(
    (point) =>
      point &&
      typeof point.label === "string" &&
      Number.isFinite(Number(point.value)),
  );
}

function truncateLabel(label: string): string {
  return label.length > 8 ? `${label.slice(0, 8)}…` : label;
}

function AgentChart({ spec }: { spec: ChartSpec }) {
  const data = spec.data
    .slice(0, 12)
    .map((point) => ({ label: point.label, value: Number(point.value) }));
  if (data.length === 0) return null;
  const seriesName = spec.unit || "数值";

  return (
    <div className="my-3 rounded-xl border border-border bg-background p-3">
      {spec.title ? (
        <p className="mb-1.5 text-xs font-medium text-foreground">{spec.title}</p>
      ) : null}
      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {spec.type === "line" ? (
            <LineChart
              data={data}
              margin={{ top: 8, right: 12, bottom: 0, left: -8 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#e5e7eb"
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tickFormatter={truncateLabel}
                tick={{ fontSize: 10, fill: "#71717a" }}
                tickLine={false}
                axisLine={{ stroke: "#e5e7eb" }}
              />
              <YAxis
                tick={{ fontSize: 10, fill: "#71717a" }}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                cursor={{ stroke: "#d4d4d8", strokeDasharray: "3 3" }}
                contentStyle={{
                  fontSize: 11,
                  borderRadius: 8,
                  border: "1px solid #e5e7eb",
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                name={seriesName}
                stroke="#8b5cf6"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          ) : (
            <BarChart
              data={data}
              margin={{ top: 8, right: 12, bottom: 0, left: -8 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#e5e7eb"
                vertical={false}
              />
              <XAxis
                dataKey="label"
                tickFormatter={truncateLabel}
                tick={{ fontSize: 10, fill: "#71717a" }}
                tickLine={false}
                axisLine={{ stroke: "#e5e7eb" }}
              />
              <YAxis
                tick={{ fontSize: 10, fill: "#71717a" }}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                cursor={{ fill: "rgba(0,0,0,0.05)" }}
                contentStyle={{
                  fontSize: 11,
                  borderRadius: 8,
                  border: "1px solid #e5e7eb",
                }}
              />
              <Bar
                dataKey="value"
                name={seriesName}
                fill="#8b5cf6"
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
                isAnimationActive={false}
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      {spec.unit ? (
        <p className="mt-1 text-[10px] text-muted-foreground">单位:{spec.unit}</p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Markdown 组件映射                                                         */
/* ------------------------------------------------------------------------ */

function PreBlock({ children }: { children?: React.ReactNode }) {
  return (
    <pre className="my-3 overflow-x-auto rounded-lg bg-muted/70 p-3 text-xs leading-5 text-foreground">
      {children}
    </pre>
  );
}

/** chart 块直接在 pre 层拦截:避免 <pre> 包住图表,也能拿到整块原始文本。 */
function renderPre(children?: React.ReactNode): React.ReactNode {
  const child = Array.isArray(children) ? children[0] : children;
  const props = (
    child as
      | React.ReactElement<{
          className?: string;
          children?: React.ReactNode;
        }>
      | undefined
      | null
  )?.props;
  if (!props) return <PreBlock>{children}</PreBlock>;

  const match = /language-(\w+)/.exec(String(props.className ?? ""));
  const raw = typeof props.children === "string" ? props.children : "";
  if (match?.[1] === "chart") {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isChartSpec(parsed)) return <AgentChart spec={parsed} />;
    } catch {
      // JSON 非法:原文展示,方便管理员发现问题
    }
    return <PreBlock>{raw}</PreBlock>;
  }
  if (match) return <PreBlock>{raw}</PreBlock>;
  return <PreBlock>{children}</PreBlock>;
}

const markdownComponents: Components = {
  pre: ({ children }) => renderPre(children),
  code: ({ className, children }) => (
    <code
      className={cn(
        "rounded bg-muted px-1 py-0.5 font-mono text-[12.5px] text-foreground",
        className,
      )}
    >
      {children}
    </code>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-xs">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/50">{children}</thead>,
  tr: ({ children }) => (
    <tr className="border-b border-border/60 last:border-0 even:bg-muted/25">
      {children}
    </tr>
  ),
  th: ({ children }) => (
    <th className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium text-muted-foreground">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-2.5 py-1.5 align-top tabular-nums">{children}</td>
  ),
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-6">{children}</li>,
  p: ({ children }) => (
    <p className="my-2 leading-6 first:mt-0 last:mb-0">{children}</p>
  ),
  h3: ({ children }) => (
    <h3 className="mb-1.5 mt-3 text-sm font-semibold text-foreground first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mb-1 mt-2.5 text-[13px] font-semibold text-foreground first:mt-0">
      {children}
    </h4>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="text-violet-600 underline-offset-2 hover:underline"
    >
      {children}
    </a>
  ),
};

/* ------------------------------------------------------------------------ */
/* 对外组件                                                                  */
/* ------------------------------------------------------------------------ */

export const AgentMarkdown = React.memo(function AgentMarkdown({
  content,
}: {
  content: string;
}) {
  return (
    <div className="text-sm text-foreground">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {content}
      </ReactMarkdown>
    </div>
  );
});
