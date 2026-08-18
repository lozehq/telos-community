import { RedeemCenter } from "@/components/admin/redeem-center";

export const dynamic = "force-dynamic";

export default function AdminRedeemPage() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          兑换码
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          生成兑换码发放限时额度、会员套餐或无限额度体验卡;查看谁兑换了什么,
          可随时撤销。
        </p>
      </div>
      <RedeemCenter />
    </div>
  );
}
