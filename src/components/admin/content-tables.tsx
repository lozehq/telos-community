"use client";

import { useMemo, useState } from "react";
import type {
  CommunityPostRecord,
  CommunityWorkRecord,
} from "@/lib/content-store";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

const PAGE_SIZE = 15;

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", { hour12: false, timeZone: "Asia/Shanghai" });
}

export function ContentTables({
  posts,
  works,
}: {
  posts: CommunityPostRecord[];
  works: CommunityWorkRecord[];
}) {
  return (
    <Card>
      <CardContent>
        <Tabs defaultValue="posts">
          <TabsList>
            <TabsTrigger value="posts">帖子 {posts.length}</TabsTrigger>
            <TabsTrigger value="works">作品 {works.length}</TabsTrigger>
          </TabsList>
          <TabsContent value="posts">
            <PostsTable posts={posts} />
          </TabsContent>
          <TabsContent value="works">
            <WorksTable works={works} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

function Pager({
  page,
  pageCount,
  total,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  onPage: (page: number) => void;
}) {
  return (
    <div className="mt-3 flex items-center gap-2">
      <span className="text-xs text-muted-foreground">共 {total} 条</span>
      <div className="ml-auto flex items-center gap-1">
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
  );
}

function PostsTable({ posts }: { posts: CommunityPostRecord[] }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? posts.filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q),
        )
      : posts;
  }, [posts, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div>
      <Input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
        placeholder="搜索标题 / 分类"
        className="mb-3 h-9 w-full max-w-xs"
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>标题</TableHead>
            <TableHead>分类</TableHead>
            <TableHead>互动</TableHead>
            <TableHead>时间</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableEmpty colSpan={4}>暂无帖子</TableEmpty>
          ) : (
            rows.map((post) => (
              <TableRow key={post.id}>
                <TableCell className="max-w-xs truncate font-medium text-foreground">
                  {post.title}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{post.category}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  ♥ {post.likes} · 💬 {post.comments} · 👁 {post.views}
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {formatTime(post.createdAt)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      <Pager
        page={page}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
      />
    </div>
  );
}

function WorksTable({ works }: { works: CommunityWorkRecord[] }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? works.filter(
          (w) =>
            w.title.toLowerCase().includes(q) ||
            w.category.toLowerCase().includes(q),
        )
      : works;
  }, [works, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div>
      <Input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
        placeholder="搜索标题 / 分类"
        className="mb-3 h-9 w-full max-w-xs"
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>标题</TableHead>
            <TableHead>分类</TableHead>
            <TableHead>点赞</TableHead>
            <TableHead>时间</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableEmpty colSpan={4}>暂无作品</TableEmpty>
          ) : (
            rows.map((work) => (
              <TableRow key={work.id}>
                <TableCell className="max-w-xs truncate font-medium text-foreground">
                  {work.title}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{work.category}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {work.likes}
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {formatTime(work.createdAt)}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      <Pager
        page={page}
        pageCount={pageCount}
        total={filtered.length}
        onPage={setPage}
      />
    </div>
  );
}
