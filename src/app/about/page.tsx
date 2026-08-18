import type { Metadata } from "next";
import SiteHeader from "@/components/site-header";
import { AboutTelosContent } from "@/components/about-telos-content";
import { FooterTapedDesign } from "@/components/ui/footer-taped-design";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "关于我们 · Telos",
  description:
    "一切智能，以人为终点。Telos 是以人为本的 AI 社区：发现、思考、共守。",
};

export default async function AboutPage() {
  const currentUser = await getCurrentUser();

  return (
    <div className="flex min-h-screen w-full flex-col bg-background">
      <SiteHeader currentUser={currentUser} />
      <main className="flex-1">
        <AboutTelosContent />
      </main>
      <FooterTapedDesign />
    </div>
  );
}
