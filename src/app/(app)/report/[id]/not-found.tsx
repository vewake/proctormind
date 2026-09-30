import Link from "next/link";
import { FileText } from "@/components/icons";
import { Button } from "@/components/ui/button";

/**
 * /report/<id> for a report that doesn't exist or belongs to someone else. Renders inside the app shell,
 * so it's a compact empty state — not the full-page 404 with its own logo and header.
 */
export default function ReportNotFound() {
  return (
    <div className="mx-auto mt-6 flex max-w-md flex-col items-center gap-3 rounded-2xl border border-line bg-surface px-6 py-8 text-center shadow-soft sm:mt-10">
      <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-surface-2 text-fg-muted ring-1 ring-line">
        <FileText weight="duotone" className="size-6" aria-hidden />
      </span>
      <h1 className="text-title-sm font-semibold tracking-[-0.025em] text-balance text-fg">We can&apos;t find that report</h1>
      <p className="text-body text-pretty text-fg-muted">
        The link may be mistyped, or the report belongs to a different account. Your own reports are on the dashboard.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href="/dashboard">Go to dashboard</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/interview/new">Start a session</Link>
        </Button>
      </div>
    </div>
  );
}
