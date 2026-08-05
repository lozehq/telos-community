import { getAdminUsers } from "@/lib/admin";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";

export default async function AdminUsersPage() {
  const users = await getAdminUsers();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          用户
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          共 {users.length} 位注册用户。管理员由环境变量{" "}
          <code className="rounded bg-neutral-100 px-1 py-0.5 text-xs">
            ADMIN_EMAILS
          </code>{" "}
          控制。
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-neutral-100 bg-neutral-50 text-xs tracking-wide text-neutral-400 uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">用户</th>
                <th className="px-4 py-3 font-medium">邮箱</th>
                <th className="px-4 py-3 font-medium">角色</th>
                <th className="px-4 py-3 font-medium">Founder</th>
                <th className="px-4 py-3 font-medium">注册时间</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-10 text-center text-neutral-400"
                  >
                    暂无用户
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr
                    key={user.id}
                    className="border-b border-neutral-50 last:border-0"
                  >
                    <td className="px-4 py-3 font-medium text-neutral-900">
                      {user.displayName}
                    </td>
                    <td className="px-4 py-3 text-neutral-500">{user.email}</td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          user.role === "admin"
                            ? "rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-700"
                            : "rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600"
                        }
                      >
                        {user.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {user.founderRank
                        ? formatFounderBadgeTitle(user.founderRank)
                        : "—"}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-neutral-400">
                      {new Date(user.createdAt).toLocaleString("zh-CN")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
