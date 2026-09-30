import "@/components/report/report.css";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { TriangleAlert } from "@/components/icons";
import { OnsiteBanner } from "@/components/prep/onsite-banner";
import { ShareReportButton } from "@/components/progress/share-report-button";
import { ReplayLink } from "@/components/coaching/replay-link";
import { Button } from "@/components/ui/button";
import { ReportView } from "@/components/report/report-view";
import { presentReport } from "@/components/report/present";
import type { InterviewReport } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { getCurrentUser } from "@/server/auth";
import { getOwnedInterview } from "@/server/queries";
import { ensureReport, getReportPageData } from "@/server/report";

export const metadata: Metadata = { title: "Session report" };

export default async function ReportPage({ params }: PageProps<"/report/[id]">) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/report/${id}`)}`);

  let interview: ReturnType<typeof getOwnedInterview> | null = null;
  try {
    interview = getOwnedInterview(user.id, id);
  } catch {
    interview = null;
  }
  // missing or someone else's → the compact in-app state in ./not-found.tsx
  if (!interview) notFound();
  if (interview.status === "active") redirect(`/interview/${id}`);

  let report: InterviewReport | null = null;
  try {
    report = await ensureReport(id);
  } catch (err) {
    console.error(`[report] could not build report for ${id}:`, err);
  }
  if (!report) return <ReportUnavailable />;

  const { extras, context } = getReportPageData(
    id,
    user.id,
    report.items.map((i) => i.itemId),
  );
  return (
    <ReportView
      // stored reports (incl. ones written by older versions) get the account name + plain-language pass
      report={presentReport(report, context)}
      extras={extras}
      dateLabel={formatDate(interview.startedAt, { month: "long", day: "numeric", year: "numeric" })}
      banner={<OnsiteBanner interviewId={id} />}
      savable
      // share links only for finished sessions (the API refuses others)
      headerActions={
        <>
          <ReplayLink interviewId={id} variant="ghost" />
          {interview.status === "completed" && <ShareReportButton interviewId={id} />}
        </>
      }
    />
  );
}

function ReportUnavailable() {
  return (
    <div className="mx-auto mt-6 flex max-w-md flex-col items-center gap-3 rounded-2xl border border-line bg-surface px-6 py-8 text-center shadow-soft">
      <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-warning-soft text-warning-fg">
        <TriangleAlert weight="duotone" className="size-6" aria-hidden />
      </span>
      <h1 className="text-title-sm font-semibold tracking-[-0.025em] text-balance text-fg">
        We couldn&apos;t build this report yet
      </h1>
      <p className="text-body text-pretty text-fg-muted">Your session was saved. Refresh in a moment and we&apos;ll try again.</p>
      <Button asChild variant="secondary" className="mt-2">
        <Link href="/dashboard">Back to dashboard</Link>
      </Button>
    </div>
  );
}
