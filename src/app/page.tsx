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
  const currentUser = await getCurrentUser();
  const existingUsers = await listUsers();
  const seedAuthorId = currentUser?.id ?? existingUsers[0]?.id;

  if (seedAuthorId) {
    await ensureSeedContent(seedAuthorId);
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
    <div className="flex min-h-screen w-full flex-col bg-white">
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
}
