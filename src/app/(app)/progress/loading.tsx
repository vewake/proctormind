import { Skeleton } from "@/components/ui/misc";

export default function ProgressLoading() {
  return (
    <div className="flex flex-col gap-10 sm:gap-12" aria-busy="true">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Skeleton className="h-10 w-44" />
          <Skeleton className="mt-3 h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-10 w-60 rounded-xl" />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="mt-3 h-8 w-56" />
            <Skeleton className="mt-3 h-4 w-72 max-w-full" />
            <Skeleton className="mt-6 h-10 w-52 rounded-full" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="mt-3 h-6 w-16" />
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
          <Skeleton className="h-12 w-40" />
          <Skeleton className="mt-5 h-2 w-full" />
          <Skeleton className="mt-6 h-32 w-full" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-5 h-48 w-full" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading your progress</span>
    </div>
  );
}
