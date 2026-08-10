import { getAdminUsers } from "@/lib/admin";
import { UsersTable } from "@/components/admin/users-table";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const users = await getAdminUsers();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-neutral-950">
          用户
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          共 {users.length} 位注册用户。管理员由环境变量{" "}
          <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">
            ADMIN_EMAILS
          </code>{" "}
          控制。
        </p>
      </div>

      <UsersTable users={users} />
    </div>
  );
}
