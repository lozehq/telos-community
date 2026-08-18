import { getAssocOverview } from "@/lib/admin";
import { AssocDashboard } from "@/components/admin/assoc-dashboard";

export const dynamic = "force-dynamic";

export default async function AdminAssocPage({
  searchParams,
}: {
  searchParams: Promise<{ ip?: string }>;
}) {
  const [overview, params] = await Promise.all([
    getAssocOverview(),
    searchParams,
  ]);
  // 深链:/admin/assoc?ip=x 从调用审计/访问分析跳过来,直接切 IP 视图并搜索。
  const ip = params.ip?.trim() ?? "";

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          关联风控
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          按 IP 聚合账号，识别一号多开 / 刷注册团伙，并直接封 IP、封号或限额
        </p>
      </div>
      <AssocDashboard
        overview={overview}
        initialQuery={ip}
        initialTab={ip ? "ips" : "clusters"}
      />
    </div>
  );
}
