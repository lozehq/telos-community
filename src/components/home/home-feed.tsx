"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Heart, MessageCircle } from "lucide-react";
import { CreatePostForm } from "@/components/home/create-post-form";
import type { FeedPostView } from "@/lib/community";
import { formatFounderBadgeTitle } from "@/lib/founder-badge";
import type { PublicUserProfile } from "@/lib/user-store";
import { POST_CATEGORIES, type PostCategory } from "@/lib/content-types";

type HomeFeedProps = {
  posts: FeedPostView[];
  currentUser: PublicUserProfile | null;
};

const feedFilters = ["全部", ...POST_CATEGORIES] as const;

export function HomeFeed({ posts, currentUser }: HomeFeedProps) {
  const router = useRouter();
  const [activeFilter, setActiveFilter] =
    useState<(typeof feedFilters)[number]>("全部");
  const [isComposerOpen, setIsComposerOpen] = useState(false);

  const visiblePosts = useMemo(() => {
    if (activeFilter === "全部") {
      return posts;
    }
    return posts.filter((post) => post.category === activeFilter);
  }, [activeFilter, posts]);

  return (
    <section id="feed" className="border-b border-neutral-100 bg-white">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:py-20">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium tracking-[0.16em] text-neutral-400 uppercase">
              Feed
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl">
              社区动态
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-neutral-500 sm:text-base">
              最新讨论、教程、作品与提问。内容可公开浏览，发帖需要登录。
            </p>
          </div>

          {currentUser ? (
            <button
              type="button"
              onClick={() => setIsComposerOpen((previous) => !previous)}
              className="text-sm font-medium text-neutral-700 hover:text-neutral-950"
            >
              {isComposerOpen ? "收起发帖" : "发布新帖"}
            </button>
          ) : (
            <Link
              href="/login"
              className="text-sm font-medium text-neutral-700 hover:text-neutral-950"
            >
              登录后发帖
            </Link>
          )}
        </div>

        {currentUser && isComposerOpen ? (
          <div className="mt-8">
            <CreatePostForm
              onCreated={() => {
                setIsComposerOpen(false);
                router.refresh();
              }}
            />
          </div>
        ) : null}

        <div className="mt-8 flex flex-wrap gap-2 text-sm">
          {feedFilters.map((filterLabel) => {
            const isActive = activeFilter === filterLabel;
            return (
              <button
                key={filterLabel}
                type="button"
                onClick={() => setActiveFilter(filterLabel)}
                className={
                  isActive
                    ? "rounded-full bg-neutral-900 px-3 py-1.5 font-medium text-white"
                    : "rounded-full border border-neutral-200 px-3 py-1.5 font-medium text-neutral-500 hover:border-neutral-300 hover:text-neutral-800"
                }
              >
                {filterLabel}
              </button>
            );
          })}
        </div>

        <div className="mt-10 grid gap-4">
          {visiblePosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 px-6 py-12 text-center">
              <p className="text-sm text-neutral-500">
                还没有内容。登录后发布第一条讨论吧。
              </p>
              {!currentUser ? (
                <Link
                  href="/register"
                  className="mt-3 inline-block text-sm font-medium text-neutral-900 underline"
                >
                  Join as Founder
                </Link>
              ) : null}
            </div>
          ) : (
            visiblePosts.map((post) => (
              <article
                key={post.id}
                className="rounded-2xl border border-neutral-200 bg-white p-5 transition hover:border-neutral-300 hover:bg-neutral-50/60 sm:p-6"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-full bg-neutral-100 text-sm font-semibold text-neutral-700">
                    {post.authorInitial}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-neutral-900">
                        {post.authorName}
                      </p>
                      {post.isEarlyMember && post.founderRank ? (
                        <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                          {formatFounderBadgeTitle(post.founderRank)}
                        </span>
                      ) : null}
                      <span className="text-xs text-neutral-400">
                        {post.publishedAtLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-400">
                      {post.category as PostCategory}
                    </p>
                  </div>
                </div>

                <h3 className="mt-4 text-lg font-semibold tracking-tight text-neutral-950 sm:text-xl">
                  {post.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-neutral-500 sm:text-base">
                  {post.summary}
                </p>

                {post.tags.length > 0 ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {post.tags.map((tag) => (
                      <span
                        key={`${post.id}-${tag}`}
                        className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-600"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-neutral-400 sm:text-sm">
                  <span className="inline-flex items-center gap-1.5">
                    <Heart className="size-3.5" />
                    {post.likes}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MessageCircle className="size-3.5" />
                    {post.comments}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Eye className="size-3.5" />
                    {post.views}
                  </span>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
