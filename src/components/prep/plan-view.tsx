"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { PageHeader } from "@/components/ui/page-title";
import { Fire, NotebookPen, Trash2, Users } from "@/components/icons";
import { api } from "@/lib/api";
import type { PlanDay, PrepPlanView } from "@/lib/prep";
import type { RoleId } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatMinutes, shortDate } from "./format";
import { MasteryRow, ReadinessRing, ReviewRow, TASK_ICON, TaskRow } from "./parts";
import { PlanForm } from "./plan-form";

function SectionTitle({ id, children, aside }: { id?: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
        {children}
      </h2>
      {aside && <div className="text-small text-fg-subtle">{aside}</div>}
    </div>
  );
}

function titleFor(view: PrepPlanView): React.ReactNode {
  const role = view.plan.targetRole || view.roleLabel;
  if (view.daysLeft == null) return <>Your prep plan</>;
  if (view.daysLeft < 0) return <>Your {role} interview has passed</>;
  if (view.daysLeft === 0) return <>Interview day</>;
  return (
    <>
      {view.daysLeft} {view.daysLeft === 1 ? "day" : "days"} to your {role} interview
    </>
  );
}

function WeekStrip({ week }: { week: PlanDay[] }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-7">
      {week.map((d) => (
        <li
          key={d.date}
          className={cn(
            "flex items-center gap-3 rounded-2xl border px-3 py-2.5 sm:flex-col sm:items-stretch sm:gap-2 sm:px-3 sm:py-3",
            d.isToday ? "border-accent/40 bg-accent-soft" : "border-line bg-surface",
            d.isInterviewDay && "border-success/40 bg-success-soft",
          )}
        >
          <div className="w-20 shrink-0 sm:w-auto">
            <p className={cn("text-caption font-semibold", d.isToday ? "text-accent" : "text-fg")}>{d.label}</p>
            <p className="text-micro text-fg-subtle tabular-nums">{d.minutes ? formatMinutes(d.minutes) : d.isInterviewDay ? "Good luck" : "Rest"}</p>
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
            {d.tasks.map((t) => {
              const Icon = TASK_ICON[t.kind];
              return (
                <span
                  key={t.id}
                  title={t.title}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-lg",
                    t.done ? "bg-success-soft text-success-fg" : "bg-surface-2 text-fg-muted",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden />
                  <span className="sr-only">
                    {t.title}
                    {t.done ? " (done)" : ""}
                  </span>
                </span>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function PlanView({ view, defaults }: { view: PrepPlanView; defaults: { roleId: RoleId; targetRole: string } }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const { forecast, stats, today, plan } = view;
  const focus = view.topics.filter((t) => t.focus);
  const other = view.topics.filter((t) => !t.focus && t.attempts > 0);
  const weekPct = stats.targetMinutesThisWeek ? Math.min(1, stats.minutesThisWeek / stats.targetMinutesThisWeek) : 0;

  const remove = async () => {
    try {
      await api("/api/prep/plan", { method: "DELETE" });
      toast.success("Plan removed");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't remove the plan");
    }
  };

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow="Prep plan"
        title={titleFor(view)}
        description={
          <>
            {plan.targetRole || view.roleLabel} · {plan.hoursPerWeek} h a week
            {plan.interviewDate ? ` · ${shortDate(plan.interviewDate)}` : ""}
          </>
        }
        actions={
          <Button variant="secondary" onClick={() => setEditing(true)}>
            <NotebookPen aria-hidden />
            Edit plan
          </Button>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card className="flex flex-col gap-5 p-6">
          <div className="flex items-center gap-5">
            <ReadinessRing value={forecast.now} label="ready now" />
            <div className="min-w-0">
              <p className="text-small font-medium text-fg-muted">Readiness</p>
              {forecast.atDate != null ? (
                <p className="mt-1 text-body text-fg">
                  <span className="font-semibold tabular-nums">{forecast.atDate}%</span> projected by your interview
                </p>
              ) : forecast.readyBy ? (
                <p className="mt-1 text-body text-fg">
                  Ready around <span className="font-semibold">{shortDate(forecast.readyBy)}</span>
                </p>
              ) : null}
              <Badge tone={forecast.onTrack ? "success" : "warning"} className="mt-2">
                {forecast.onTrack ? "On track" : forecast.hoursNeeded ? `Aim for ${forecast.hoursNeeded} h / week` : "Tight timeline"}
              </Badge>
            </div>
          </div>
          <p className="text-small text-pretty text-fg-muted">{forecast.note}</p>
          <div className="grid grid-cols-2 gap-3 border-t border-line pt-4">
            <div>
              <p className="flex items-center gap-1.5 text-caption text-fg-subtle">
                <Fire className="size-3.5 text-orange" aria-hidden /> Streak
              </p>
              <p className="mt-0.5 text-title-sm font-semibold tracking-[-0.02em] text-fg tabular-nums">
                {stats.streakDays} {stats.streakDays === 1 ? "day" : "days"}
              </p>
            </div>
            <div>
              <p className="text-caption text-fg-subtle">This week</p>
              <p className="mt-0.5 text-title-sm font-semibold tracking-[-0.02em] text-fg tabular-nums">
                {formatMinutes(stats.minutesThisWeek)}
                <span className="text-small font-normal text-fg-subtle"> / {formatMinutes(stats.targetMinutesThisWeek)}</span>
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.round(weekPct * 100)}%` }} />
              </div>
            </div>
          </div>
          {plan.jdSkills.length > 0 && (
            <div className="border-t border-line pt-4">
              <p className="mb-2 text-caption text-fg-subtle">From the job description</p>
              <div className="flex flex-wrap gap-1.5">
                {plan.jdSkills.map((s) => (
                  <Badge key={s} tone="outline">
                    {s}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </Card>

        <Card className="p-6">
          <SectionTitle aside={today.minutes ? formatMinutes(today.minutes) : undefined}>
            {today.isInterviewDay ? "Today" : "Today’s plan"}
          </SectionTitle>
          {today.tasks.length ? (
            <ul className="divide-y divide-line">
              {today.tasks.map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          ) : (
            <div className="rounded-2xl bg-surface-2 px-4 py-6 text-center">
              <p className="text-body font-medium text-fg">Rest day</p>
              <p className="mt-1 text-small text-fg-muted">Recovery is part of the plan. Feel free to do a quick review if you&rsquo;re itching to.</p>
            </div>
          )}
        </Card>
      </div>

      <section aria-labelledby="week-title">
        <SectionTitle id="week-title">This week</SectionTitle>
        <WeekStrip week={view.week} />
      </section>

      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-6">
        <section aria-labelledby="topics-title">
          <SectionTitle id="topics-title" aside="Chance of handling a question at your target level">
            Focus topics
          </SectionTitle>
          <Card className="px-5 py-1">
            <ul className="divide-y divide-line">
              {focus.map((t) => (
                <MasteryRow key={t.topicId} topic={t} />
              ))}
            </ul>
          </Card>
          {other.length > 0 && (
            <>
              <p className="mt-6 mb-2 text-small font-medium text-fg-muted">Also practised</p>
              <Card className="px-5 py-1">
                <ul className="divide-y divide-line">
                  {other.map((t) => (
                    <MasteryRow key={t.topicId} topic={t} />
                  ))}
                </ul>
              </Card>
            </>
          )}
        </section>

        <section aria-labelledby="review-title" id="review" className="scroll-mt-24">
          <SectionTitle id="review-title" aside={view.review.cleared ? `${view.review.cleared} cleared` : undefined}>
            Review queue
          </SectionTitle>
          <Card className="px-5 py-1">
            {view.review.due.length ? (
              <ul className="divide-y divide-line">
                {view.review.due.slice(0, 8).map((c) => (
                  <ReviewRow key={c.itemId} card={c} />
                ))}
              </ul>
            ) : (
              <div className="py-6 text-center">
                <p className="text-body font-medium text-fg">Nothing due</p>
                <p className="mt-1 text-small text-pretty text-fg-muted">
                  {view.review.upcoming
                    ? `${view.review.upcoming} question${view.review.upcoming === 1 ? "" : "s"} will come back for review over the next few days.`
                    : "Questions you miss come back here a day later — then again a few days after, until they stick."}
                </p>
              </div>
            )}
          </Card>
          <Card className="mt-4 flex items-start gap-4 p-5">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
              <Users className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium text-fg">Virtual onsite</p>
              <p className="mt-0.5 text-small text-pretty text-fg-muted">Screen, coding, domain and behavioral rounds back to back — then a panel-style debrief.</p>
              <Button asChild size="sm" variant="link" className="mt-1">
                <Link href="/onsite">Set one up</Link>
              </Button>
            </div>
          </Card>
        </section>
      </div>

      <div className="flex justify-center">
        <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
          <Trash2 aria-hidden />
          Remove plan
        </Button>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent title="Edit your plan" description="Changes apply from today. Your progress is kept." className="max-w-xl">
          <PlanForm initial={plan} defaults={defaults} onDone={() => setEditing(false)} submitLabel="Save plan" />
        </DialogContent>
      </Dialog>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent title="Remove your plan?" description="Your answers, topic progress and review queue stay — only the schedule goes.">
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmDelete(false);
                void remove();
              }}
            >
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
