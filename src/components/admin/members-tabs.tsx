"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { UsersTable } from "@/components/admin/users-table";
import { ContentTables } from "@/components/admin/content-tables";
import type { AdminUserListItem } from "@/lib/user-store";
import type {
  CommunityPostRecord,
  CommunityWorkRecord,
} from "@/lib/content-store";

export function MembersTabs({
  users,
  posts,
  works,
}: {
  users: AdminUserListItem[];
  posts: CommunityPostRecord[];
  works: CommunityWorkRecord[];
}) {
  return (
    <Card>
      <CardContent>
        <Tabs defaultValue="users">
          <TabsList>
            <TabsTrigger value="users">用户 {users.length}</TabsTrigger>
            <TabsTrigger value="posts">帖子 {posts.length}</TabsTrigger>
            <TabsTrigger value="works">作品 {works.length}</TabsTrigger>
          </TabsList>
          <TabsContent value="users">
            <UsersTable users={users} />
          </TabsContent>
          <TabsContent value="posts">
            <ContentTables posts={posts} works={[]} />
          </TabsContent>
          <TabsContent value="works">
            <ContentTables posts={[]} works={works} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
