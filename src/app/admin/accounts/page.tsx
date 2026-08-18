import { getAccountsOverview } from "@/lib/admin";
import { AccountsCenter } from "@/components/admin/accounts-center";

export const dynamic = "force-dynamic";

export default async function AdminAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ focus?: string }>;
}) {
  const [accounts, params] = await Promise.all([
    getAccountsOverview(),
    searchParams,
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          账号中心
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          一个账号的全部信息:套餐与有效期、免费额度、周期用量、倍率、密钥、IP
          与设备指纹、近 7 日消耗 —— 点开任意行即可管理
        </p>
      </div>
      <AccountsCenter accounts={accounts} focusUserId={params.focus ?? null} />
    </div>
  );
}
