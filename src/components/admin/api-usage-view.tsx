"use client";

import { useState } from "react";
import type { ApiUsageAudit } from "@/lib/admin";
import { formatCredits } from "@/lib/pricing";
import { cn } from "@/lib/utils";

type TabId = "keys" | "ips" | "models" | "recent";

const TABS: { id: TabId; label: string }[] = [
  { id: "keys", label: "按密钥" },
  { id: "ips", label: "按 IP" },
  { id: "models", label: "按模型" },
  { id: "recent", label: "最近调用" },
];

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function formatTime(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("zh-CN", { hour12: false });
}

export function ApiUsageView({ data }: { data: ApiUsageAudit }) {
  const [tab, setTab] = useState<TabId>("keys");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          API 使用审计
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          每次调用记录真实 IP、所用密钥、模型、token 与消耗。聚合为累计总量，最近调用保留明细。
        </p>
      </div>

      {/* Totals */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="总调用次数" value={formatNumber(data.totals.calls)} />
        <StatCard label="总 Token" value={formatNumber(data.totals.totalTokens)} />
        <StatCard label="总消耗额度" value={formatCredits(data.totals.cost)} />
        <StatCard
          label="活跃密钥 / IP"
          value={`${data.keys.length} / ${data.ips.length}`}
        />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "rounded-md border px-3 py-1.5 text-xs font-medium transition",
              tab === item.id
                ? "border-violet-500 bg-violet-50 text-violet-700"
                : "border-neutral-200 text-neutral-600 hover:bg-neutral-50",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "keys" ? <KeysTable data={data} /> : null}
      {tab === "ips" ? <IpsTable data={data} /> : null}
      {tab === "models" ? <ModelsTable data={data} /> : null}
      {tab === "recent" ? <RecentTable data={data} /> : null}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <p className="text-xs text-neutral-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-neutral-900 tabular-nums">
        {value}
      </p>
    </div>
  );
}

function TableShell({
  title,
  head,
  children,
  empty,
}: {
  title: string;
  head: React.ReactNode;
  children: React.ReactNode;
  empty: boolean;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
      <div className="border-b border-neutral-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-neutral-900">{title}</h2>
      </div>
      {empty ? (
        <div className="px-5 py-12 text-center text-sm text-neutral-400">
          暂无数据 —— 有真实 API 调用后这里会显示。
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-neutral-100 bg-neutral-50 text-xs text-neutral-400 uppercase">
              {head}
            </thead>
            <tbody>{children}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function KeysTable({ data }: { data: ApiUsageAudit }) {
  return (
    <TableShell
      title={`密钥用量（${data.keys.length}）`}
      empty={data.keys.length === 0}
      head={
        <tr>
          <th className="px-3 py-2 font-medium">密钥 / 用户</th>
          <th className="px-3 py-2 font-medium">次数</th>
          <th className="px-3 py-2 font-medium">Token</th>
          <th className="px-3 py-2 font-medium">消耗</th>
          <th className="px-3 py-2 font-medium">最近 IP</th>
          <th className="px-3 py-2 font-medium">最近调用</th>
        </tr>
      }
    >
      {data.keys.map((row) => (
        <tr key={row.keyId} className="border-b border-neutral-50 last:border-0">
          <td className="px-3 py-2">
            <p className="font-mono text-[12px] text-neutral-900">
              {row.keyPrefix || row.keyId.slice(0, 8)}…
            </p>
            <p className="text-[11px] text-neutral-400">
              {row.displayName || "—"}
              {row.email ? `（${row.email}）` : ""}
            </p>
          </td>
          <td className="px-3 py-2 tabular-nums">{formatNumber(row.count)}</td>
          <td className="px-3 py-2 tabular-nums">{formatNumber(row.totalTokens)}</td>
          <td className="px-3 py-2 tabular-nums">{formatCredits(row.cost)}</td>
          <td className="px-3 py-2 font-mono text-[12px] text-neutral-600">
            {row.lastIp || "—"}
          </td>
          <td className="px-3 py-2 text-[12px] text-neutral-500">
            {formatTime(row.lastAt)}
          </td>
        </tr>
      ))}
    </TableShell>
  );
}

function IpsTable({ data }: { data: ApiUsageAudit }) {
  return (
    <TableShell
      title={`IP 用量（${data.ips.length}）`}
      empty={data.ips.length === 0}
      head={
        <tr>
          <th className="px-3 py-2 font-medium">IP</th>
          <th className="px-3 py-2 font-medium">次数</th>
          <th className="px-3 py-2 font-medium">Token</th>
          <th className="px-3 py-2 font-medium">消耗</th>
          <th className="px-3 py-2 font-medium">最近密钥</th>
          <th className="px-3 py-2 font-medium">最近调用</th>
        </tr>
      }
    >
      {data.ips.map((row) => (
        <tr key={row.ip} className="border-b border-neutral-50 last:border-0">
          <td className="px-3 py-2 font-mono text-[12px] text-neutral-900">
            {row.ip}
          </td>
          <td className="px-3 py-2 tabular-nums">{formatNumber(row.count)}</td>
          <td className="px-3 py-2 tabular-nums">{formatNumber(row.totalTokens)}</td>
          <td className="px-3 py-2 tabular-nums">{formatCredits(row.cost)}</td>
          <td className="px-3 py-2 font-mono text-[12px] text-neutral-600">
            {row.lastKeyPrefix || "—"}
          </td>
          <td className="px-3 py-2 text-[12px] text-neutral-500">
            {formatTime(row.lastAt)}
          </td>
        </tr>
      ))}
    </TableShell>
  );
}

function ModelsTable({ data }: { data: ApiUsageAudit }) {
  return (
    <TableShell
      title={`模型用量（${data.models.length}）`}
      empty={data.models.length === 0}
      head={
        <tr>
          <th className="px-3 py-2 font-medium">模型</th>
          <th className="px-3 py-2 font-medium">次数</th>
          <th className="px-3 py-2 font-medium">Token</th>
          <th className="px-3 py-2 font-medium">消耗</th>
        </tr>
      }
    >
      {data.models.map((row) => (
        <tr key={row.model} className="border-b border-neutral-50 last:border-0">
          <td className="px-3 py-2 font-mono text-[12px] text-neutral-900">
            {row.model}
          </td>
          <td className="px-3 py-2 tabular-nums">{formatNumber(row.count)}</td>
          <td className="px-3 py-2 tabular-nums">{formatNumber(row.totalTokens)}</td>
          <td className="px-3 py-2 tabular-nums">{formatCredits(row.cost)}</td>
        </tr>
      ))}
    </TableShell>
  );
}

function RecentTable({ data }: { data: ApiUsageAudit }) {
  return (
    <TableShell
      title={`最近调用（${data.recent.length}）`}
      empty={data.recent.length === 0}
      head={
        <tr>
          <th className="px-3 py-2 font-medium">时间</th>
          <th className="px-3 py-2 font-medium">IP</th>
          <th className="px-3 py-2 font-medium">密钥 / 用户</th>
          <th className="px-3 py-2 font-medium">模型</th>
          <th className="px-3 py-2 font-medium">类型</th>
          <th className="px-3 py-2 font-medium">Token（入/出）</th>
          <th className="px-3 py-2 font-medium">消耗</th>
        </tr>
      }
    >
      {data.recent.map((row, index) => (
        <tr
          key={`${row.ts}-${index}`}
          className="border-b border-neutral-50 last:border-0"
        >
          <td className="px-3 py-2 text-[12px] text-neutral-500">
            {formatTime(row.ts)}
          </td>
          <td className="px-3 py-2 font-mono text-[12px] text-neutral-700">
            {row.ip}
          </td>
          <td className="px-3 py-2">
            <span className="font-mono text-[12px] text-neutral-900">
              {row.keyPrefix || "—"}
            </span>
            {row.displayName ? (
              <span className="ml-1 text-[11px] text-neutral-400">
                {row.displayName}
              </span>
            ) : null}
          </td>
          <td className="px-3 py-2 font-mono text-[12px] text-neutral-700">
            {row.model}
          </td>
          <td className="px-3 py-2 text-[11px] text-neutral-500">
            {row.endpoint}
          </td>
          <td className="px-3 py-2 tabular-nums text-[12px]">
            {formatNumber(row.inputTokens)} / {formatNumber(row.outputTokens)}
          </td>
          <td className="px-3 py-2 tabular-nums">{formatCredits(row.cost)}</td>
        </tr>
      ))}
    </TableShell>
  );
}
