import { getAdminUsers, getAdminPosts, getAdminWorks } from "@/lib/admin";
import { MembersTabs } from "@/components/admin/members-tabs";

export const dynamic = "force-dynamic";

export default async function AdminMembersPage() {
  const [users, posts, works] = await Promise.all([
    getAdminUsers(),
    getAdminPosts(),
    getAdminWorks(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          用户与内容
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          用户 {users.length} · 帖子 {posts.length} · 作品 {works.length}
        </p>
      </div>

      <MembersTabs users={users} posts={posts} works={works} />
    </div>
  );
}
