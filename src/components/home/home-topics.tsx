import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { homepageTopics } from "@/data/homepage";

export function HomeTopics() {
  return (
    <section id="topics" className="border-b border-neutral-100 bg-white">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:py-20">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium tracking-[0.16em] text-neutral-400 uppercase">
              Topics
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl">
              从这些话题开始
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-neutral-500 sm:text-base">
              不知道发什么也没关系。先从模型、Agent、提示词、作品或问答切入。
            </p>
          </div>
          <Link
            href="#feed"
            className="inline-flex items-center gap-1 text-sm font-medium text-neutral-700 hover:text-neutral-950"
          >
            查看全部动态
            <ArrowUpRight className="size-4" />
          </Link>
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {homepageTopics.map((topic) => {
            const TopicIcon = topic.icon;
            return (
              <Link
                key={topic.id}
                href={topic.href}
                className="group rounded-2xl border border-neutral-200 bg-white p-5 transition hover:border-neutral-300 hover:bg-neutral-50"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 text-neutral-700 transition group-hover:border-neutral-300">
                    <TopicIcon className="size-5" />
                  </div>
                  <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-500">
                    {topic.tag}
                  </span>
                </div>
                <h3 className="mt-4 text-lg font-semibold text-neutral-950">
                  {topic.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-neutral-500">
                  {topic.description}
                </p>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
