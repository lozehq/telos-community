import { getKeyAccessOverview } from "@/lib/admin";
import { KeyAccessView } from "@/components/admin/key-access-view";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "密钥与 IP · Telos Admin",
};

export default async function AdminAccessPage() {
  const overview = await getKeyAccessOverview();
  return <KeyAccessView overview={overview} />;
}
