import { AdminApiManager } from "@/components/admin/admin-api-manager";
import { getAdminApiOverview, getAdminUsers } from "@/lib/admin";
import { getDefaultQuotaCredits } from "@/lib/api-config-store";

export const dynamic = "force-dynamic";

export default async function AdminApiPage() {
  const [overview, defaultQuota, users] = await Promise.all([
    getAdminApiOverview(),
    getDefaultQuotaCredits(),
    getAdminUsers(),
  ]);

  return (
    <AdminApiManager
      overview={overview}
      defaultQuota={defaultQuota}
      users={users}
    />
  );
}
