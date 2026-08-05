import { getAdminPosts, getAdminWorks } from "@/lib/admin";

export default async function AdminContentPage() {
  const [posts, works] = await Promise.all([getAdminPosts(), getAdminWorks()]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          内容
        </h1>
        <p className="mt-1 text-sm text-neutral-500">
          帖子 {posts.length} · 作品 {works.length}
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-neutral-900">最新帖子</h2>
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-neutral-100 bg-neutral-50 text-xs text-neutral-400 uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">标题</th>
                  <th className="px-4 py-3 font-medium">分类</th>
                  <th className="px-4 py-3 font-medium">互动</th>
                  <th className="px-4 py-3 font-medium">时间</th>
                </tr>
              </thead>
              <tbody>
                {posts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-neutral-400"
                    >
                      暂无帖子
                    </td>
                  </tr>
                ) : (
                  posts.map((post) => (
                    <tr
                      key={post.id}
                      className="border-b border-neutral-50 last:border-0"
                    >
                      <td className="max-w-xs truncate px-4 py-3 font-medium text-neutral-900">
                        {post.title}
                      </td>
                      <td className="px-4 py-3 text-neutral-500">
                        {post.category}
                      </td>
                      <td className="px-4 py-3 text-neutral-400">
                        ♥ {post.likes} · 💬 {post.comments} · 👁 {post.views}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-neutral-400">
                        {new Date(post.createdAt).toLocaleString("zh-CN")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-neutral-900">最新作品</h2>
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-neutral-100 bg-neutral-50 text-xs text-neutral-400 uppercase">
                <tr>
                  <th className="px-4 py-3 font-medium">标题</th>
                  <th className="px-4 py-3 font-medium">分类</th>
                  <th className="px-4 py-3 font-medium">点赞</th>
                  <th className="px-4 py-3 font-medium">时间</th>
                </tr>
              </thead>
              <tbody>
                {works.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-neutral-400"
                    >
                      暂无作品
                    </td>
                  </tr>
                ) : (
                  works.map((work) => (
                    <tr
                      key={work.id}
                      className="border-b border-neutral-50 last:border-0"
                    >
                      <td className="max-w-xs truncate px-4 py-3 font-medium text-neutral-900">
                        {work.title}
                      </td>
                      <td className="px-4 py-3 text-neutral-500">
                        {work.category}
                      </td>
                      <td className="px-4 py-3 text-neutral-400">
                        {work.likes}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-neutral-400">
                        {new Date(work.createdAt).toLocaleString("zh-CN")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
