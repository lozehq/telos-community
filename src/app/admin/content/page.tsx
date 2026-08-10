import { getAdminPosts, getAdminWorks } from "@/lib/admin";
import { ContentTables } from "@/components/admin/content-tables";

export const dynamic = "force-dynamic";

export default async function AdminContentPage() {
  const [posts, works] = await Promise.all([getAdminPosts(), getAdminWorks()]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-neutral-950">
          内容
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          社区帖子与作品一览。帖子 {posts.length} · 作品 {works.length}。
        </p>
      </div>

      <ContentTables posts={posts} works={works} />
    </div>
  );
}
