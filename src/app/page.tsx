import SiteHeader from "@/components/site-header";
import { HomeHero } from "@/components/home-hero";
import { HomeTopics } from "@/components/home/home-topics";
import { HomeFeed } from "@/components/home/home-feed";
import { HomeWorks } from "@/components/home/home-works";
import { HomeEarlyMembers } from "@/components/home/home-early-members";
import { FooterTapedDesign } from "@/components/ui/footer-taped-design";
import { getCurrentUser } from "@/lib/auth";
import {
  getCommunityStats,
  getEarlyMemberViews,
  getFeedPosts,
  getWorkItems,
} from "@/lib/community";
import { ensureSeedContent } from "@/lib/content-store";
import { countEarlyMembers, listUsers } from "@/lib/user-store";

export default async function Home() {
  try {
    const currentUser = await getCurrentUser();
    const existingUsers = await listUsers();
    const seedAuthorId = currentUser?.id ?? existingUsers[0]?.id;

    if (seedAuthorId) {
      try {
        await ensureSeedContent(seedAuthorId);
      } catch (seedError) {
        console.warn("[home] seed content skipped", seedError);
      }
    }

    const [stats, posts, works, earlyMembers, earlyMemberTotal] =
      await Promise.all([
        getCommunityStats(),
        getFeedPosts({ limit: 30 }),
        getWorkItems({ limit: 18 }),
        getEarlyMemberViews({ limit: 16 }),
        countEarlyMembers(),
      ]);

    return (
      <div className="flex min-h-screen w-full flex-col bg-background">
        <SiteHeader currentUser={currentUser} />
        <main className="flex-1">
          <HomeHero currentUser={currentUser} stats={stats} />
          <HomeTopics />
          <HomeFeed posts={posts} currentUser={currentUser} />
          <HomeWorks works={works} currentUser={currentUser} />
          <HomeEarlyMembers
            isLoggedIn={Boolean(currentUser)}
            members={earlyMembers}
            totalCount={earlyMemberTotal}
          />
        </main>
        <FooterTapedDesign />
      </div>
    );
  } catch (error) {
    console.error("[home] render failed", error);
    return (
      <div className="flex min-h-screen w-full flex-col bg-background">
        <SiteHeader currentUser={null} />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 py-24 text-center">
          <p className="text-sm tracking-[0.16em] text-muted-foreground uppercase">
            Telos
          </p>
          <h1 className="mt-4 text-2xl font-semibold text-foreground">
            页面暂时不可用
          </h1>
          <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">
            服务端加载出错。请刷新重试；若持续出现，请检查 Vercel 函数日志。
          </p>
          <a
            href="/"
            className="mt-8 inline-flex h-10 items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-medium text-white"
          >
            重新加载
          </a>
        </main>
        <FooterTapedDesign />
      </div>
    );
  }
}
