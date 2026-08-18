"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpDown, Download, UserCog } from "lucide-react";
import type { AdminUserListItem } from "@/lib/user-store";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";

const PAGE_SIZE = 20;
type SortKey = "createdAt-desc" | "createdAt-asc" | "role" | "name";

function csvDownload(rows: AdminUserListItem[]) {
  const escape = (cell: string | number) => {
    const text = String(cell ?? "");
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = ["用户", "邮箱", "角色", "创始成员排名", "注册时间"];
  const body = rows.map((u) => [
    u.displayName,
    u.email,
    u.role,
    u.founderRank ?? "",
    new Date(u.createdAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }),
  ]);
  const csv = [header, ...body]
    .map((row) => row.map(escape).join(","))
    .join("\n");
  const blob = new Blob(["\uFEFF" + csv], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "telos-users.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export function UsersTable({ users }: { users: AdminUserListItem[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("createdAt-desc");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = q
      ? users.filter(
          (u) =>
            u.displayName.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q),
        )
      : [...users];
    list = list.sort((a, b) => {
      switch (sort) {
        case "createdAt-asc":
          return (
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
        case "role":
          return a.role === b.role ? 0 : a.role === "admin" ? -1 : 1;
        case "name":
          return a.displayName.localeCompare(b.displayName);
        default:
          return (
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
      }
    });
    return list;
  }, [users, query, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <Card>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="搜索用户名 / 邮箱"
            className="h-9 w-full max-w-xs"
          />
          <div className="w-36">
            <Select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              aria-label="排序方式"
              className="h-9"
            >
              <option value="createdAt-desc">最新注册</option>
              <option value="createdAt-asc">最早注册</option>
              <option value="role">按角色</option>
              <option value="name">按用户名</option>
            </Select>
          </div>
          <span className="text-xs text-muted-foreground">
            共 {filtered.length} 位
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => csvDownload(filtered)}
            >
              <Download />
              导出 CSV
            </Button>
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>用户</TableHead>
              <TableHead>邮箱</TableHead>
              <TableHead>角色</TableHead>
              <TableHead>创始成员</TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1">
                  注册时间 <ArrowUpDown className="size-3 opacity-50" />
                </span>
              </TableHead>
              <TableHead>管理</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageRows.length === 0 ? (
              <TableEmpty colSpan={6}>暂无用户</TableEmpty>
            ) : (
              pageRows.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="font-medium text-foreground">
                    {user.displayName}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {user.email}
                  </TableCell>
                  <TableCell>
                    <Badge variant={user.role === "admin" ? "violet" : "secondary"}>
                      {user.role === "admin" ? "管理员" : "成员"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {user.founderRank
                      ? formatFounderBadgeTitle(user.founderRank)
                      : "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {new Date(user.createdAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`/admin/accounts?focus=${user.id}`}
                      className="inline-flex items-center gap-1 text-xs text-brand hover:underline"
                    >
                      <UserCog className="size-3.5" />
                      管理
                    </Link>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div className="flex items-center justify-end gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => p - 1)}
            disabled={page <= 1}
          >
            上一页
          </Button>
          <span className="px-1 text-xs text-muted-foreground tabular-nums">
            {page} / {pageCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= pageCount}
          >
            下一页
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
