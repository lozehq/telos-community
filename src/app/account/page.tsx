import type { Metadata } from "next";
import Link from "next/link";
import SiteHeader from "@/components/site-header";
import { EarlyMemberBadge } from "@/components/early-member-badge";
import { FooterTapedDesign } from "@/components/ui/footer-taped-design";
import { getCurrentUser } from "@/lib/auth";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";

export const metadata: Metadata = {
  title: "Account · Telos",
  description: "View your community identity and founder badge",
};

export default async function AccountPage() {
  const currentUser = await getCurrentUser();
  const founderRank = currentUser?.founderRank ?? null;

  return (
    <div className="flex min-h-screen w-full flex-col bg-white">
      <SiteHeader currentUser={currentUser} />

      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16 sm:py-20">
        {!currentUser ? (
          <section className="space-y-8">
            <div className="space-y-3">
              <p className="text-sm tracking-[0.16em] text-neutral-400">
                ACCOUNT
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">
                Account
              </h1>
              <p className="max-w-xl text-base leading-7 text-neutral-500">
                Browsing does not require login. After signing in, you can view
                your display name, email, and founder badge here.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-sm">
              <Link
                href="/"
                className="font-medium text-neutral-900 underline-offset-4 hover:underline"
              >
                Continue browsing
              </Link>
              <Link
                href="/login"
                className="font-medium text-neutral-500 underline-offset-4 hover:text-neutral-900 hover:underline"
              >
                Log in
              </Link>
              <Link
                href="/register"
                className="font-medium text-neutral-900 underline-offset-4 hover:underline"
              >
                Join as Founder
              </Link>
            </div>
          </section>
        ) : (
          <section className="space-y-12">
            <div className="space-y-4">
              <p className="text-sm tracking-[0.16em] text-neutral-400">
                ACCOUNT
              </p>
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 sm:text-4xl">
                  {currentUser.displayName}
                </h1>
                {currentUser.isEarlyMember && founderRank ? (
                  <EarlyMemberBadge size="md" founderRank={founderRank} />
                ) : null}
              </div>
              <p className="text-base text-neutral-500">{currentUser.email}</p>
            </div>

            <div className="grid gap-10 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-sm text-neutral-400">Community badge</p>
                <p className="text-lg font-medium text-neutral-900">
                  {currentUser.isEarlyMember && founderRank
                    ? formatFounderBadgeTitle(founderRank)
                    : "Member"}
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-sm text-neutral-400">Joined</p>
                <p className="text-lg font-medium text-neutral-900">
                  {new Date(currentUser.createdAt).toLocaleString("en-US")}
                </p>
              </div>
            </div>

            {currentUser.isEarlyMember && founderRank ? (
              <p className="max-w-xl text-base leading-7 text-neutral-500">
                Thank you for joining Telos early. Your{" "}
                {formatFounderBadgeTitle(founderRank)} badge is permanent.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-6 text-sm">
              <Link
                href="/"
                className="font-medium text-neutral-900 underline-offset-4 hover:underline"
              >
                Back to home
              </Link>
              <Link
                href="/about"
                className="font-medium text-neutral-500 underline-offset-4 hover:text-neutral-900 hover:underline"
              >
                About us
              </Link>
            </div>
          </section>
        )}
      </main>

      <FooterTapedDesign />
    </div>
  );
}
