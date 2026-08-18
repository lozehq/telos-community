import { ApiCenter } from "@/components/admin/api-center";
import {
  getAdminApiOverview,
  getAdminUsers,
  getApiUsageAudit,
  getBusinessOverview,
} from "@/lib/admin";
import { getDefaultQuotaCredits, getModelConfigs } from "@/lib/api-config-store";
import {
  getUsageTimeseries,
  getCostBreakdownByModel,
  getCostBreakdownByUser,
} from "@/lib/quota-store";

export const dynamic = "force-dynamic";

export default async function AdminApiPage() {
  const [
    overview,
    defaultQuota,
    users,
    audit,
    usageTimeseries,
    usageTimeseries30,
    modelConfigs,
    business,
  ] = await Promise.all([
    getAdminApiOverview(),
    getDefaultQuotaCredits(),
    getAdminUsers(),
    getApiUsageAudit(),
    getUsageTimeseries(7),
    getUsageTimeseries(30),
    getModelConfigs(),
    getBusinessOverview(),
  ]);

  const modelIds = modelConfigs.map((model) => model.id);
  const userIds = users.map((user) => user.id);

  const [costByModel, costByUserRaw] = await Promise.all([
    getCostBreakdownByModel(modelIds, 7),
    getCostBreakdownByUser(userIds, 7),
  ]);

  const userNameById = new Map(
    users.map((user) => [
      user.id,
      user.displayName ? `${user.displayName}（${user.email}）` : user.email,
    ]),
  );
  // id 保留 userId(账号中心跳转用),name 为显示名。
  const costByUser = costByUserRaw.map((item) => ({
    ...item,
    name: userNameById.get(item.id) ?? item.id,
  }));

  return (
    <ApiCenter
      overview={overview}
      defaultQuota={defaultQuota}
      audit={audit}
      usageTimeseries={usageTimeseries}
      usageTimeseries30={usageTimeseries30}
      costByModel={costByModel}
      costByUser={costByUser}
      business={business}
    />
  );
}
