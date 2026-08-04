"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { CreateWorkForm } from "@/components/home/create-work-form";
import type { WorkItemView } from "@/lib/community";
import type { PublicUserProfile } from "@/lib/user-store";

type HomeWorksProps = {
  works: WorkItemView[];
  currentUser: PublicUserProfile | null;
};

export function HomeWorks({ works, currentUser }: HomeWorksProps) {
  const router = useRouter();
  const [isComposerOpen, setIsComposerOpen] = useState(false);

  return (
    <section id="works" className="border-b border-neutral-100 bg-neutral-50/50">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:py-20">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium tracking-[0.16em] text-neutral-400 uppercase">
              Showcase
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl">
              灵感与作品
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-neutral-500 sm:text-base">
              精选图像、Agent、提示词与工作流。登录后可直接发布。
            </p>
          </div>

          {currentUser ? (
            <button
              type="button"
              onClick={() => setIsComposerOpen((previous) => !previous)}
              className="text-sm font-medium text-neutral-700 hover:text-neutral-950"
            >
              {isComposerOpen ? "收起发布" : "发布你的作品"}
            </button>
          ) : (
            <Link
              href="/login"
              className="text-sm font-medium text-neutral-700 hover:text-neutral-950"
            >
              登录后发布作品
            </Link>
          )}
        </div>

        {currentUser && isComposerOpen ? (
          <div className="mt-8">
            <CreateWorkForm
              onCreated={() => {
                setIsComposerOpen(false);
                router.refresh();
              }}
            />
          </div>
        ) : null}

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {works.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed border-neutral-200 bg-white px-6 py-12 text-center">
              <p className="text-sm text-neutral-500">
                作品墙还是空的，欢迎发布第一个灵感。
              </p>
            </div>
          ) : (
            works.map((work) => (
              <article
                key={work.id}
                className="overflow-hidden rounded-2xl border border-neutral-200 bg-white transition hover:border-neutral-300"
              >
                <div
                  className={`flex h-40 items-end bg-gradient-to-br p-4 ${work.coverGradient}`}
                >
                  <span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-medium text-neutral-700 backdrop-blur">
                    {work.category}
                  </span>
                </div>
                <div className="p-4">
                  <h3 className="text-base font-semibold text-neutral-950">
                    {work.title}
                  </h3>
                  <p className="mt-2 line-clamp-2 text-sm leading-6 text-neutral-500">
                    {work.description}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-sm text-neutral-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="flex size-6 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-700">
                        {work.authorInitial}
                      </span>
                      {work.authorName}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Heart className="size-3.5" />
                      {work.likes}
                    </span>
                  </div>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
