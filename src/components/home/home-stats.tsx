import type { CommunityStatView } from "@/lib/community";

type HomeStatsProps = {
  stats: CommunityStatView[];
};

export function HomeStats({ stats }: HomeStatsProps) {
  return (
    <section className="border-b border-neutral-100 bg-neutral-50/70">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-6 px-6 py-10 sm:grid-cols-4 sm:gap-8">
        {stats.map((stat) => (
          <div key={stat.id} className="text-center sm:text-left">
            <p className="text-3xl font-semibold tracking-tight text-neutral-950">
              {stat.value}
            </p>
            <p className="mt-1 text-sm font-medium text-neutral-700">
              {stat.label}
            </p>
            <p className="mt-1 text-xs text-neutral-400">{stat.hint}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
