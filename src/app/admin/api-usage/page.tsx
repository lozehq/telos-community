import { ApiUsageView } from "@/components/admin/api-usage-view";
import { getApiUsageAudit } from "@/lib/admin";

export const dynamic = "force-dynamic";

export default async function AdminApiUsagePage() {
  const data = await getApiUsageAudit();
  return <ApiUsageView data={data} />;
}
