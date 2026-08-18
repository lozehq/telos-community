"use client";

import * as React from "react";
import { Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * Generic data table with built-in client-side search, sort, pagination, and
 * CSV export. Replaces the per-table toolbar/pagination logic that was
 * duplicated across the admin audit views.
 */

export type DataTableColumn<T> = {
  key: string;
  header: React.ReactNode;
  render: (row: T) => React.ReactNode;
  /** Value used for sorting (and CSV export). Defaults to no sorting. */
  sortValue?: (row: T) => string | number;
  /** Value written to CSV. Defaults to sortValue. */
  csvValue?: (row: T) => string | number;
  className?: string;
  headerClassName?: string;
};

function toCsvCell(cell: string | number): string {
  const text = String(cell ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
): void {
  const csv = [headers, ...rows]
    .map((row) => row.map(toCsvCell).join(","))
    .join("\n");
  // Prepend BOM so Excel reads UTF-8 (Chinese) correctly.
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchPlaceholder = "搜索…",
  searchText,
  exportFileName,
  pageSize = 20,
  emptyText = "暂无数据",
  className,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  /** Return the searchable text for a row. Omit to disable search. */
  searchText?: (row: T) => string;
  exportFileName?: string;
  pageSize?: number;
  emptyText?: string;
  className?: string;
}) {
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [sort, setSort] = React.useState<{ key: string; dir: 1 | -1 } | null>(
    null,
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    let result = rows;
    if (q && searchText) {
      result = result.filter((row) => searchText(row).toLowerCase().includes(q));
    }
    if (sort) {
      const column = columns.find((c) => c.key === sort.key);
      if (column?.sortValue) {
        const getValue = column.sortValue;
        result = [...result].sort((a, b) => {
          const va = getValue(a);
          const vb = getValue(b);
          if (typeof va === "number" && typeof vb === "number") {
            return (va - vb) * sort.dir;
          }
          return String(va).localeCompare(String(vb)) * sort.dir;
        });
      }
    }
    return result;
  }, [rows, query, sort, columns, searchText]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  function toggleSort(key: string) {
    setSort((prev) =>
      prev?.key === key
        ? prev.dir === 1
          ? { key, dir: -1 }
          : null
        : { key, dir: -1 },
    );
  }

  function handleExport() {
    if (!exportFileName) return;
    const headers = columns.map((c) =>
      typeof c.header === "string" ? c.header : c.key,
    );
    const data = filtered.map((row) =>
      columns.map((c) => {
        if (c.csvValue) return c.csvValue(row);
        if (c.sortValue) return c.sortValue(row);
        return "";
      }),
    );
    downloadCsv(exportFileName, headers, data);
  }

  return (
    <div className={className}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {searchText ? (
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder={searchPlaceholder}
              className="h-9 pl-8"
            />
          </div>
        ) : null}
        <span className="text-xs text-muted-foreground">
          共 {filtered.length} 条
        </span>
        <div className="ml-auto flex items-center gap-2">
          {exportFileName ? (
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download />
              导出 CSV
            </Button>
          ) : null}
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
            >
              上一页
            </Button>
            <span className="px-1 text-xs text-muted-foreground tabular-nums">
              {currentPage} / {pageCount}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              disabled={currentPage >= pageCount}
            >
              下一页
            </Button>
          </div>
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => {
              const sortable = Boolean(column.sortValue);
              const activeSort = sort?.key === column.key;
              return (
                <TableHead
                  key={column.key}
                  className={cn(
                    column.headerClassName,
                    sortable && "cursor-pointer select-none",
                  )}
                  onClick={sortable ? () => toggleSort(column.key) : undefined}
                >
                  <span className="inline-flex items-center gap-1">
                    {column.header}
                    {sortable ? (
                      <span className="text-[10px] text-muted-foreground">
                        {activeSort ? (sort.dir === 1 ? "↑" : "↓") : "↕"}
                      </span>
                    ) : null}
                  </span>
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageRows.length === 0 ? (
            <TableEmpty colSpan={columns.length}>{emptyText}</TableEmpty>
          ) : (
            pageRows.map((row) => (
              <TableRow key={rowKey(row)}>
                {columns.map((column) => (
                  <TableCell key={column.key} className={column.className}>
                    {column.render(row)}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
