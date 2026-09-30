import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, CircleCheck, Fire, Target } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Eyebrow, ProgressBar } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import type { DailyChallenge, HabitView } from "@/lib/progress";
import { PRACTICE_DIFFICULTIES, type ItemKind } from "@/lib/types";

/** Today's challenge + streak pieces, shared by /progress and the dashboard card. Server-safe (no hooks). */

const KIND_LABEL: Record<ItemKind, string> = { coding: "Coding", mcq: "Multiple choice", conceptual: "Conceptual" };

export function kindsLabel(kinds: ItemKind[]): string {
  return kinds.map((k) => KIND_LABEL[k]).join(" & ");
}

function challengeStatus(c: DailyChallenge): string {
  if (c.done) return `Solved ${c.solvedToday} today. Nice work — a new one is waiting tomorrow.`;
  if (c.attemptedToday > 0) {
    return `${c.attemptedToday} tried today, none solved yet. One more?`;
  }
  return "Solve one question in this topic today to complete it.";
}

export function ChallengeBody({ challenge, compact = false }: { challenge: DailyChallenge; compact?: boolean }) {
  const c = challenge;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <Eyebrow>Today&apos;s challenge</Eyebrow>
        {c.done && (
          <Badge tone="success">
            <CircleCheck weight="fill" />
            Done
          </Badge>
        )}
      </div>
      <h2
        className={cn(
          "mt-2 font-semibold tracking-[-0.03em] text-fg",
          compact ? "text-title-sm" : "text-title sm:text-display-sm",
        )}
      >
        {c.topicLabel}
      </h2>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Badge tone="accent">{PRACTICE_DIFFICULTIES[c.difficulty].label}</Badge>
        <Badge tone="outline">{kindsLabel(c.kinds)}</Badge>
      </div>
      <p className="mt-3 text-body text-fg-muted">{c.reason}</p>
      <p className={cn("mt-1 text-body", c.done ? "text-success-fg" : "text-fg")}>{challengeStatus(c)}</p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        <Button asChild variant={c.done ? "secondary" : "primary"}>
          <Link href={c.href}>
            {c.done ? "Do another" : "Start today's challenge"}
            <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}

/** Mon–Sun dots for the weekly goal. */
export function WeekDots({ week }: { week: HabitView["goal"]["week"] }) {
  return (
    <ol className="grid grid-cols-7 gap-1.5" aria-label="This week">
      {week.map((d) => (
        <li key={d.date} className="flex flex-col items-center gap-1.5">
          <span
            className={cn(
              "inline-flex size-8 items-center justify-center rounded-full text-caption font-medium tabular-nums",
              d.active ? "bg-accent-solid text-accent-fg" : "bg-surface-2 text-fg-subtle ring-1 ring-line",
              d.isToday && !d.active && "ring-2 ring-accent/60",
              d.future && "opacity-60",
            )}
            aria-label={`${d.label}${d.isToday ? " (today)" : ""}: ${d.active ? "practiced" : d.future ? "coming up" : "no practice"}`}
          >
            {/* the weekday is already written underneath, so the dot carries the date */}
            {d.active ? <Check weight="bold" className="size-3.5" aria-hidden /> : Number(d.date.slice(8, 10)) || ""}
          </span>
          <span className={cn("text-micro", d.isToday ? "font-semibold text-fg" : "text-fg-subtle")} aria-hidden>
            {d.isToday ? "Today" : d.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function StreakFigure({ habit, size = "lg" }: { habit: HabitView; size?: "lg" | "sm" }) {
  const on = habit.currentStreak > 0;
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-2xl",
          size === "lg" ? "size-12" : "size-10",
          on ? "bg-orange-soft text-orange" : "bg-surface-2 text-fg-subtle ring-1 ring-line",
        )}
      >
        <Fire weight={on ? "fill" : "duotone"} className={size === "lg" ? "size-6" : "size-5"} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="flex items-baseline gap-1.5">
          <span className={cn("leading-none font-semibold tracking-[-0.04em] text-fg", size === "lg" ? "text-display" : "text-title")}>
            {habit.currentStreak}
          </span>
          <span className="text-body text-fg-muted">day streak</span>
        </p>
        <p className="mt-1 text-small text-fg-muted">
          {habit.activeToday
            ? "Today counts."
            : on
              ? "Answer one question today to keep it going."
              : "Answer one question today to start one."}
          {habit.bestStreak > 0 && <span className="text-fg-subtle"> · Best {habit.bestStreak}</span>}
        </p>
      </div>
    </div>
  );
}

export function GoalLine({ habit }: { habit: HabitView }) {
  const { goal } = habit;
  const met = goal.thisWeek >= goal.daysPerWeek;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-small">
        <span className="text-fg">
          <span className="font-semibold">{goal.thisWeek}</span> of {goal.daysPerWeek} days this week
          {met && <span className="text-success-fg"> · goal met</span>}
        </span>
        {goal.weeksInARow > 1 && (
          <span className="text-fg-muted">
            {goal.weeksInARow} weeks in a row
          </span>
        )}
      </div>
      <ProgressBar value={goal.thisWeek / goal.daysPerWeek} tone={met ? "success" : "accent"} className="mt-2" />
    </div>
  );
}

/** Before any practice at all: the invitation where the history will go. */
export function FirstSessionInvite({ href, roleLabel }: { href: string; roleLabel: string }) {
  return (
    <Card className="flex flex-col items-center px-6 py-12 text-center">
      <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
        <Target weight="duotone" className="size-6" aria-hidden />
      </span>
      <p className="mt-4 text-body-lg font-medium text-fg">Your {roleLabel} progress starts with one session</p>
      <p className="mt-1 max-w-md text-small text-fg-muted">
        Answer a few questions and this page fills in: your level over time, strong and weak topics, and what to
        practice next.
      </p>
      <Button asChild className="mt-5">
        <Link href={href}>
          Start practicing
          <ArrowRight />
        </Link>
      </Button>
    </Card>
  );
}
