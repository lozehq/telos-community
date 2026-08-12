export default function GlobalLoading() {
  return (
    <div className="flex min-h-screen w-full flex-col bg-white">
      {/* Header skeleton */}
      <div className="flex h-16 items-center justify-between border-b border-neutral-100 px-6">
        <div className="h-6 w-24 animate-pulse rounded bg-neutral-200" />
        <div className="flex items-center gap-4">
          <div className="h-4 w-16 animate-pulse rounded bg-neutral-200" />
          <div className="h-4 w-16 animate-pulse rounded bg-neutral-200" />
          <div className="h-8 w-20 animate-pulse rounded-full bg-neutral-200" />
        </div>
      </div>

      {/* Hero skeleton */}
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center px-6 pt-20 pb-16 text-center">
        <div className="h-4 w-32 animate-pulse rounded bg-neutral-200" />
        <div className="mt-6 h-10 w-96 animate-pulse rounded bg-neutral-200" />
        <div className="mt-4 h-4 w-72 animate-pulse rounded bg-neutral-200" />
        <div className="mt-8 flex gap-3">
          <div className="h-10 w-28 animate-pulse rounded-full bg-neutral-200" />
          <div className="h-10 w-28 animate-pulse rounded-full bg-neutral-200" />
        </div>
      </div>

      {/* Content skeleton */}
      <div className="mx-auto w-full max-w-5xl px-6 pb-24">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="flex flex-col gap-3 rounded-xl border border-neutral-100 p-5"
            >
              <div className="h-4 w-3/4 animate-pulse rounded bg-neutral-200" />
              <div className="h-3 w-full animate-pulse rounded bg-neutral-100" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-neutral-100" />
              <div className="mt-2 flex gap-2">
                <div className="h-5 w-12 animate-pulse rounded-full bg-neutral-100" />
                <div className="h-5 w-12 animate-pulse rounded-full bg-neutral-100" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
