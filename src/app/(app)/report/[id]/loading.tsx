import { Skeleton } from "@/components/ui/misc";
import { Spinner } from "@/components/ui/spinner";

/** Shown while the report loads — or is being written for the first time (can take a few seconds). */
export default function ReportLoading() {
  return (
    <div className="flex flex-col gap-14 sm:gap-16" aria-busy="true" aria-live="polite">
      <div className="flex flex-col gap-5">
        <Skeleton className="h-5 w-24 rounded-full" />
        <div className="relative overflow-hidden rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-8 lg:p-10">
          <div className="flex flex-wrap gap-3">
            <Skeleton className="h-6 w-36 rounded-full" />
            <Skeleton className="h-6 w-40 rounded-full" />
          </div>
          <Skeleton className="mt-5 h-10 w-72 max-w-full" />
          <div className="mt-8 grid items-center gap-8 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-12">
            <div className="flex flex-col items-center gap-4">
              <div className="skeleton size-44 rounded-full" />
              <Skeleton className="h-6 w-28 rounded-full" />
            </div>
            <div className="rounded-2xl border border-line p-5 sm:p-6">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="mt-3 h-11 w-24" />
              <Skeleton className="mt-4 h-1.5 w-full rounded-full" />
              <Skeleton className="mt-4 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-4/5" />
            </div>
          </div>
          <div className="mt-8 border-t border-line pt-6">
            <p className="flex items-center gap-2 text-small font-medium text-fg-muted">
              <Spinner className="size-4 text-accent" />
              Preparing your report…
            </p>
            <Skeleton className="mt-3 h-4 w-full" />
            <Skeleton className="mt-2 h-4 w-11/12" />
            <Skeleton className="mt-2 h-4 w-3/5" />
          </div>
        </div>
      </div>

      <div>
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="mt-3 h-7 w-56" />
        <div className="mt-6 grid gap-x-10 gap-y-5 rounded-2xl border border-line bg-surface p-6 shadow-soft sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <div className="flex justify-between">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-10" />
              </div>
              <Skeleton className="mt-2.5 h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-5 shadow-soft">
            <Skeleton className="size-10 rounded-xl" />
            <div className="flex-1">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="mt-2 h-3.5 w-3/4" />
            </div>
            <Skeleton className="h-6 w-12" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading your report</span>
    </div>
  );
}
