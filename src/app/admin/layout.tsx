import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import { requireAdminUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Admin · Telos",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const adminUser = await requireAdminUser();
  if (!adminUser) {
    redirect("/login?next=/admin");
  }

  return (
    <AdminShell
      adminDisplayName={adminUser.displayName}
      adminEmail={adminUser.email}
    >
      {children}
    </AdminShell>
  );
}
