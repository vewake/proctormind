import { Skeleton } from "@/components/ui/misc";

export default function DashboardLoading() {
  return (
    <div className="flex flex-col gap-10 sm:gap-12" aria-busy="true">
      <div>
        <Skeleton className="h-9 w-44" />
        <Skeleton className="mt-3 h-8 w-64 max-w-full rounded-full" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
          <Skeleton className="h-9 w-40 rounded-xl" />
          <Skeleton className="mt-5 h-6 w-72 max-w-full" />
          <Skeleton className="mt-2 h-4 w-full max-w-md" />
          <Skeleton className="mt-5 h-10 w-40 rounded-full" />
        </div>
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
          <Skeleton className="h-9 w-32 rounded-xl" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="mt-4 h-4 w-full" />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-2xl border border-line bg-surface p-4 shadow-soft">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="mt-2 h-7 w-12" />
          </div>
        ))}
      </div>
      <div>
        <Skeleton className="h-4 w-28" />
        <div className="mt-3 rounded-2xl border border-line bg-surface shadow-soft">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3.5 border-b border-line px-5 py-3.5 last:border-0">
              <Skeleton className="size-9 rounded-xl" />
              <div className="flex-1">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="mt-2 h-3 w-24" />
              </div>
              <Skeleton className="h-5 w-12" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Loading your dashboard</span>
    </div>
  );
}
