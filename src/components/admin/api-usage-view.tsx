"use client";

import { useMemo, useState } from "react";
import { Activity, Coins, Cpu, Fingerprint, Download } from "lucide-react";
import type { ApiUsageAudit } from "@/lib/admin";
import { formatCredits } from "@/lib/pricing";
import { StatCard } from "@/components/admin/stat-card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

function formatTime(ts: number | null): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("zh-CN", { hour12: false });
}

/** Trigger a client-side CSV download from a matrix of rows. */
function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (cell: string | number) => {
    const text = String(cell ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [headers, ...rows].map((row) => row.map(escape).join(",")).join("\n");
  // Prepend BOM so Excel reads UTF-8 (Chinese) correctly.
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const PAGE_SIZE = 20;

export function ApiUsageView({ data }: { data: ApiUsageAudit }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-neutral-950">
          API 使用审计
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          每次调用记录真实 IP、所用密钥、模型、token 与消耗。累计总量精确，最近调用保留明细。
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="总调用次数"
          value={formatNumber(data.totals.calls)}
          icon={Activity}
          accent="violet"
        />
        <StatCard
          label="总 Token"
          value={formatNumber(data.totals.totalTokens)}
          icon={Cpu}
          accent="sky"
        />
        <StatCard
          label="总消耗额度"
          value={formatCredits(data.totals.cost)}
          icon={Coins}
          accent="amber"
        />
        <StatCard
          label="活跃密钥 / IP"
          value={`${data.keys.length} / ${data.ips.length}`}
          icon={Fingerprint}
          accent="emerald"
        />
      </div>

      <Card>
        <CardContent>
          <Tabs defaultValue="keys">
            <TabsList>
              <TabsTrigger value="keys">按密钥</TabsTrigger>
              <TabsTrigger value="ips">按 IP</TabsTrigger>
              <TabsTrigger value="models">按模型</TabsTrigger>
              <TabsTrigger value="recent">最近调用</TabsTrigger>
            </TabsList>

            <TabsContent value="keys">
              <KeysTable data={data} />
            </TabsContent>
            <TabsContent value="ips">
              <IpsTable data={data} />
            </TabsContent>
            <TabsContent value="models">
              <ModelsTable data={data} />
            </TabsContent>
            <TabsContent value="recent">
              <RecentTable data={data} />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}

/** Shared search box + pagination + export toolbar wrapping a table. */
function DataToolbar({
  query,
  onQuery,
  placeholder,
  page,
  pageCount,
  onPage,
  total,
  onExport,
}: {
  query: string;
  onQuery: (value: string) => void;
  placeholder: string;
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
  onExport: () => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <Input
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        placeholder={placeholder}
        className="h-9 w-full max-w-xs"
      />
      <span className="text-xs text-muted-foreground">共 {total} 条</span>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={onExport}>
          <Download />
          导出 CSV
        </Button>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPage(page - 1)}
            disabled={page <= 1}
          >
            上一页
          </Button>
          <span className="px-1 text-xs text-muted-foreground tabular-nums">
            {page} / {Math.max(1, pageCount)}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPage(page + 1)}
            disabled={page >= pageCount}
          >
            下一页
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Generic client-side filter + paginate hook-like helper. */
function usePagedFilter<T>(
  items: T[],
  query: string,
  matches: (item: T, q: string) => boolean,
) {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q ? items.filter((item) => matches(item, q)) : items;
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    return { filtered, pageCount };
  }, [items, query, matches]);
}

function KeysTable({ data }: { data: ApiUsageAudit }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const { filtered, pageCount } = usePagedFilter(
    data.keys,
    query,
    (row, q) =>
      row.keyPrefix.toLowerCase().includes(q) ||
      row.email.toLowerCase().includes(q) ||
      row.displayName.toLowerCase().includes(q),
  );
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <DataToolbar
        query={query}
        onQuery={(value) => {
          setQuery(value);
          setPage(1);
        }}
        placeholder="搜索密钥前缀 / 用户 / 邮箱"
        page={page}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
        onExport={() =>
          downloadCsv(
            "api-usage-keys.csv",
            ["密钥前缀", "用户", "邮箱", "次数", "Token", "消耗", "最近IP", "最近调用"],
            filtered.map((r) => [
              r.keyPrefix,
              r.displayName,
              r.email,
              r.count,
              r.totalTokens,
              r.cost,
              r.lastIp,
              formatTime(r.lastAt),
            ]),
          )
        }
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>密钥 / 用户</TableHead>
            <TableHead>次数</TableHead>
            <TableHead>Token</TableHead>
            <TableHead>消耗</TableHead>
            <TableHead>最近 IP</TableHead>
            <TableHead>最近调用</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.length === 0 ? (
            <TableEmpty colSpan={6}>暂无数据</TableEmpty>
          ) : (
            pageRows.map((row) => (
              <TableRow key={row.keyId}>
                <TableCell>
                  <p className="font-mono text-[12px] text-neutral-900">
                    {row.keyPrefix || row.keyId.slice(0, 8)}…
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {row.displayName || "—"}
                    {row.email ? `（${row.email}）` : ""}
                  </p>
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(row.count)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(row.totalTokens)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatCredits(row.cost)}
                </TableCell>
                <TableCell className="font-mono text-[12px] text-neutral-600">
                  {row.lastIp || "—"}
                </TableCell>
                <TableCell className="text-[12px] text-muted-foreground">
                  {formatTime(row.lastAt)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </>
  );
}

function IpsTable({ data }: { data: ApiUsageAudit }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const { filtered, pageCount } = usePagedFilter(
    data.ips,
    query,
    (row, q) =>
      row.ip.toLowerCase().includes(q) ||
      row.lastKeyPrefix.toLowerCase().includes(q),
  );
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <DataToolbar
        query={query}
        onQuery={(value) => {
          setQuery(value);
          setPage(1);
        }}
        placeholder="搜索 IP / 密钥前缀"
        page={page}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
        onExport={() =>
          downloadCsv(
            "api-usage-ips.csv",
            ["IP", "次数", "Token", "消耗", "最近密钥", "最近调用"],
            filtered.map((r) => [
              r.ip,
              r.count,
              r.totalTokens,
              r.cost,
              r.lastKeyPrefix,
              formatTime(r.lastAt),
            ]),
          )
        }
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>IP</TableHead>
            <TableHead>次数</TableHead>
            <TableHead>Token</TableHead>
            <TableHead>消耗</TableHead>
            <TableHead>最近密钥</TableHead>
            <TableHead>最近调用</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.length === 0 ? (
            <TableEmpty colSpan={6}>暂无数据</TableEmpty>
          ) : (
            pageRows.map((row) => (
              <TableRow key={row.ip}>
                <TableCell className="font-mono text-[12px] text-neutral-900">
                  {row.ip}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(row.count)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(row.totalTokens)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatCredits(row.cost)}
                </TableCell>
                <TableCell className="font-mono text-[12px] text-neutral-600">
                  {row.lastKeyPrefix || "—"}
                </TableCell>
                <TableCell className="text-[12px] text-muted-foreground">
                  {formatTime(row.lastAt)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </>
  );
}

function ModelsTable({ data }: { data: ApiUsageAudit }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const { filtered, pageCount } = usePagedFilter(data.models, query, (row, q) =>
    row.model.toLowerCase().includes(q),
  );
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <DataToolbar
        query={query}
        onQuery={(value) => {
          setQuery(value);
          setPage(1);
        }}
        placeholder="搜索模型"
        page={page}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
        onExport={() =>
          downloadCsv(
            "api-usage-models.csv",
            ["模型", "次数", "Token", "消耗"],
            filtered.map((r) => [r.model, r.count, r.totalTokens, r.cost]),
          )
        }
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>模型</TableHead>
            <TableHead>次数</TableHead>
            <TableHead>Token</TableHead>
            <TableHead>消耗</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.length === 0 ? (
            <TableEmpty colSpan={4}>暂无数据</TableEmpty>
          ) : (
            pageRows.map((row) => (
              <TableRow key={row.model}>
                <TableCell className="font-mono text-[12px] text-neutral-900">
                  {row.model}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(row.count)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(row.totalTokens)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatCredits(row.cost)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </>
  );
}

function RecentTable({ data }: { data: ApiUsageAudit }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const { filtered, pageCount } = usePagedFilter(
    data.recent,
    query,
    (row, q) =>
      row.ip.toLowerCase().includes(q) ||
      row.model.toLowerCase().includes(q) ||
      row.keyPrefix.toLowerCase().includes(q) ||
      row.displayName.toLowerCase().includes(q),
  );
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <>
      <DataToolbar
        query={query}
        onQuery={(value) => {
          setQuery(value);
          setPage(1);
        }}
        placeholder="搜索 IP / 模型 / 密钥 / 用户"
        page={page}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
        onExport={() =>
          downloadCsv(
            "api-usage-recent.csv",
            ["时间", "IP", "密钥", "用户", "模型", "类型", "输入Token", "输出Token", "消耗"],
            filtered.map((r) => [
              formatTime(r.ts),
              r.ip,
              r.keyPrefix,
              r.displayName,
              r.model,
              r.endpoint,
              r.inputTokens,
              r.outputTokens,
              r.cost,
            ]),
          )
        }
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>时间</TableHead>
            <TableHead>IP</TableHead>
            <TableHead>密钥 / 用户</TableHead>
            <TableHead>模型</TableHead>
            <TableHead>类型</TableHead>
            <TableHead>Token（入/出）</TableHead>
            <TableHead>消耗</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.length === 0 ? (
            <TableEmpty colSpan={7}>暂无数据</TableEmpty>
          ) : (
            pageRows.map((row, index) => (
              <TableRow key={`${row.ts}-${index}`}>
                <TableCell className="text-[12px] text-muted-foreground">
                  {formatTime(row.ts)}
                </TableCell>
                <TableCell className="font-mono text-[12px] text-neutral-700">
                  {row.ip}
                </TableCell>
                <TableCell>
                  <span className="font-mono text-[12px] text-neutral-900">
                    {row.keyPrefix || "—"}
                  </span>
                  {row.displayName ? (
                    <span className="ml-1 text-[11px] text-muted-foreground">
                      {row.displayName}
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-[12px] text-neutral-700">
                  {row.model}
                </TableCell>
                <TableCell className="text-[11px] text-muted-foreground">
                  {row.endpoint}
                </TableCell>
                <TableCell className="text-[12px] tabular-nums">
                  {formatNumber(row.inputTokens)} / {formatNumber(row.outputTokens)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatCredits(row.cost)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </>
  );
}
