import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, FileText } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ReplayPlayer } from "@/components/coaching/replay/replay-player";
import { PageHeader } from "@/components/coaching/ui";
import { INTERVIEW_MODES } from "@/lib/types";
import type { ReplayView } from "@/lib/coaching";
import { formatDate } from "@/lib/utils";
import { getCurrentUser } from "@/server/auth";
import { getReplay } from "@/server/coaching/replay";
import { HttpError } from "@/server/http";

export const metadata: Metadata = { title: "Session replay" };

function minutes(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m < 1 ? "under a minute" : m === 1 ? "1 minute" : `${m} minutes`;
}

export default async function ReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/replay/${id}`)}`);

  let data: ReplayView;
  try {
    data = getReplay(user.id, id);
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) notFound();
    throw err;
  }

  const active = data.status === "active";
  const back = active
    ? { href: `/interview/${id}`, label: "Back to the session" }
    : data.status === "completed"
      ? { href: `/report/${id}`, label: "Back to the report" }
      : { href: "/dashboard", label: "Back to the dashboard" };
  const empty = data.turns.length === 0 && data.frames.length === 0;

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        back={
          <Link href={back.href} className="inline-flex items-center gap-1.5 text-small font-medium text-fg-muted hover:text-fg">
            <ArrowLeft className="size-4" aria-hidden />
            {back.label}
          </Link>
        }
        eyebrow="Session replay"
        title={INTERVIEW_MODES[data.mode].label}
        description={
          <>
            {formatDate(data.startedAt, { month: "long", day: "numeric", year: "numeric" })} · {minutes(data.durationMs)} ·{" "}
            {data.items.length === 1 ? "1 question" : `${data.items.length} questions`}
            {active && " · still in progress"}
          </>
        }
        actions={
          data.status === "completed" ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={`/report/${id}`}>
                <FileText aria-hidden />
                View report
              </Link>
            </Button>
          ) : null
        }
      />
      {empty ? (
        <div className="rounded-2xl border border-line bg-surface p-10 text-center shadow-soft">
          <h2 className="text-title-sm font-semibold tracking-[-0.02em]">Nothing to replay yet</h2>
          <p className="mt-2 text-body text-fg-muted">Once you talk or write code in this session, you can watch it back here.</p>
        </div>
      ) : (
        <ReplayPlayer data={data} />
      )}
    </div>
  );
}
