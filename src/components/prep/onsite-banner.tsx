import "server-only";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowRight, Users } from "@/components/icons";
import { getCurrentUser } from "@/server/auth";
import { loopForInterview } from "@/server/prep";

/**
 * Report-header banner for interviews that are a round of a virtual onsite loop ("Round 2 of 4 done —
 * continue to the next round"). Server component; renders nothing for ordinary interviews.
 */
export async function OnsiteBanner({ interviewId }: { interviewId: string }) {
  const user = await getCurrentUser();
  if (!user) return null;
  const found = loopForInterview(user.id, interviewId);
  if (!found) return null;
  const { loop, index } = found;
  const next = loop.next ? loop.rounds.find((r) => r.key === loop.next) : null;
  const done = loop.rounds.filter((r) => r.status === "completed").length;
  const allDone = loop.status === "active" && !next;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-accent/30 bg-accent-soft/60 px-5 py-4 sm:flex-row sm:items-center print:hidden">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface text-accent">
        <Users className="size-4.5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-fg">
          Onsite round {index + 1} of {loop.rounds.length}
          <span className="font-normal text-fg-muted"> · {done} done</span>
        </p>
        <p className="text-small text-fg-muted">
          {loop.debrief
            ? "Your panel debrief is ready."
            : next
              ? `Up next: ${next.label}.`
              : allDone
                ? "All rounds done — get your panel debrief."
                : "This loop has finished."}
        </p>
      </div>
      <Button asChild size="sm" className="shrink-0">
        <Link href={`/onsite/${loop.id}`}>
          {loop.debrief ? "See the debrief" : next ? "Continue the onsite" : "Get the debrief"}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </div>
  );
}
