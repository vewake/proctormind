import "server-only";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ArrowRight, CalendarDays, RotateCcw } from "@/components/icons";
import { getCurrentUser } from "@/server/auth";
import { getTodaySummary, userTimeZone } from "@/server/prep";
import { formatMinutes } from "./format";
import { ReadinessRing, TaskRow } from "./parts";
import { TimeZoneSync } from "./tz-sync";

/**
 * Dashboard card: today's prep-plan tasks, due reviews and readiness. Server component, no props — it reads
 * the signed-in user. Renders a "make a plan" prompt when the user has no plan.
 */
export async function TodayPlanCard() {
  const user = await getCurrentUser();
  if (!user) return null;
  const summary = getTodaySummary(user.id, await userTimeZone());

  if (!summary.hasPlan) {
    return (
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
        <TimeZoneSync />
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <CalendarDays className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body-lg font-semibold tracking-[-0.01em] text-fg">Have an interview coming up?</p>
          <p className="mt-0.5 text-small text-pretty text-fg-muted">
            Get a day-by-day plan aimed at your weak spots, with a readiness forecast.
            {summary.dueReviews > 0 && (
              <>
                {" "}
                <span className="text-fg">
                  {summary.dueReviews} missed question{summary.dueReviews === 1 ? "" : "s"}
                </span>{" "}
                {summary.dueReviews === 1 ? "is" : "are"} ready to review.
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {summary.dueReviews > 0 && (
            <Button asChild variant="ghost" size="sm">
              <Link href="/plan#review">
                <RotateCcw aria-hidden />
                Review
              </Link>
            </Button>
          )}
          <Button asChild size="sm">
            <Link href="/plan">
              Make a plan
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </div>
      </Card>
    );
  }

  const { view } = summary;
  const open = view.today.tasks.filter((t) => !t.done);
  const doneCount = view.today.tasks.length - open.length;
  return (
    <Card className="p-5 sm:p-6">
      <TimeZoneSync />
      <div className="flex items-start gap-5">
        <ReadinessRing value={view.forecast.now} size={72} />
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium text-fg-subtle">
            {view.daysLeft != null && view.daysLeft >= 0
              ? view.daysLeft === 0
                ? "Interview day"
                : `${view.daysLeft} ${view.daysLeft === 1 ? "day" : "days"} to go`
              : "Your prep plan"}
            {view.stats.streakDays > 1 ? ` · ${view.stats.streakDays}-day streak` : ""}
          </p>
          <p className="mt-0.5 text-body-lg font-semibold tracking-[-0.01em] text-fg">
            {view.today.tasks.length === 0
              ? "Rest day — nothing scheduled"
              : open.length === 0
                ? "Today’s plan is done. Nice work."
                : `Today: ${open.length} ${open.length === 1 ? "task" : "tasks"} · ${formatMinutes(open.reduce((s, t) => s + t.minutes, 0))}`}
          </p>
          {doneCount > 0 && open.length > 0 && <p className="text-caption text-fg-subtle">{doneCount} done</p>}
        </div>
        <Button asChild variant="ghost" size="sm" className="hidden shrink-0 sm:inline-flex">
          <Link href="/plan">
            Open plan
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
      {open.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {open.slice(0, 3).map((t) => (
            <TaskRow key={t.id} task={t} compact />
          ))}
        </ul>
      )}
      <Button asChild variant="ghost" size="sm" className="mt-2 sm:hidden">
        <Link href="/plan">
          Open plan
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </Card>
  );
}
