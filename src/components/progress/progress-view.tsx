import * as React from "react";
import Link from "next/link";
import { Users, ArrowRight, ChartLineUp, ClipboardList, CodeXml, FileUser, Lightbulb, Sparkles, Target, Timer, type IconType } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { practiceHref } from "@/lib/prep";
import { formatMinutes, levelName, shortDay, type NextStep, type ProgressView as Data } from "@/lib/progress";
import type { InterviewMode } from "@/lib/types";
import { ReadinessChart, SkillChart, WeeklyTimeChart } from "./charts";
import { GoalPicker } from "./goal-picker";
import { RoleSwitcher } from "./role-switcher";
import { StreakCalendar } from "./streak-calendar";
import { ChallengeBody, FirstSessionInvite, GoalLine, StreakFigure } from "./today";
import { HeatLegend, TopicHeatmap } from "./topic-heatmap";
import { TimeZoneSync } from "./tz-sync";

/** The /progress page body. Pure view — the page loads the data. */

const MODE_META: Record<InterviewMode, { label: string; icon: IconType; tile: string }> = {
  oa: { label: "Online Assessment", icon: ClipboardList, tile: "bg-accent-soft text-accent" },
  technical: { label: "Technical Interview", icon: CodeXml, tile: "bg-info-soft text-info" },
  resume: { label: "Resume Deep-Dive", icon: FileUser, tile: "bg-orange-soft text-orange" },
  behavioral: { label: "Behavioral Interview", icon: Users, tile: "bg-warning-soft text-warning-fg" },
  practice: { label: "Practice", icon: Target, tile: "bg-success-soft text-success" },
};

function SectionHeader({ id, title, sub, aside }: { id: string; title: string; sub?: string; aside?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <h2 id={id} className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
          {title}
        </h2>
        {sub && <p className="mt-0.5 text-small text-fg-muted">{sub}</p>}
      </div>
      {aside}
    </div>
  );
}

function ChartCard({ id, title, sub, legend, children }: { id: string; title: string; sub: string; legend?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex">
      <Card className="flex w-full flex-col p-4 sm:p-5">
        <h2 id={id} className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
          {title}
        </h2>
        <p className="mt-0.5 text-small text-fg-muted">{sub}</p>
        {legend && <div className="mt-3">{legend}</div>}
        <div className="mt-4 flex-1">{children}</div>
      </Card>
    </section>
  );
}

function ChartEmpty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[180px] items-center justify-center rounded-xl border border-dashed border-line-strong px-6 text-center text-small text-fg-muted">
      {children}
    </div>
  );
}

function StatTile({ label, value, sub }: { label: string; value: React.ReactNode; sub: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-surface p-4 shadow-soft sm:p-5">
      <dt className="text-small text-fg-muted">{label}</dt>
      <dd className="mt-1.5 text-title leading-tight font-semibold tracking-[-0.03em] text-fg">{value}</dd>
      <dd className="mt-1 text-caption text-fg-subtle">{sub}</dd>
    </div>
  );
}

function levelSub(current: number | null, change: number | null): string {
  if (current == null) return "Shows up after your first answers";
  if (change == null) return "From your first session";
  const first = current - change;
  const moved = levelName(first) !== levelName(current);
  if (change >= 0.15) return moved ? `Up from ${levelName(first)}` : "Up a little since you started";
  if (change <= -0.15) return moved ? `Down from ${levelName(first)}` : "Down a little since you started";
  return "Holding steady";
}

const STEP_ICON: Record<NextStep["kind"], IconType> = {
  topic: Target,
  "new-topic": Sparkles,
  mock: Timer,
  first: Lightbulb,
};

function NextSteps({ steps }: { steps: NextStep[] }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {steps.map((s) => {
        const Icon = STEP_ICON[s.kind];
        return (
          <li key={`${s.kind}-${s.href}`}>
            <Link
              href={s.href}
              className="group flex h-full items-center gap-4 rounded-2xl border border-line bg-surface p-4 shadow-soft transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift"
            >
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                <Icon weight="duotone" className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold tracking-[-0.01em] text-fg">{s.label}</span>
                <span className="mt-0.5 block text-small text-fg-muted">{s.detail}</span>
              </span>
              <ArrowRight
                className="size-4 shrink-0 text-fg-subtle transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:text-fg"
                aria-hidden
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function ModeBars({ modes }: { modes: Data["modes"] }) {
  const max = Math.max(1, ...modes.map((m) => m.count));
  return (
    <ul className="flex flex-col gap-4">
      {modes.map((m) => {
        const meta = MODE_META[m.mode];
        const Icon = meta.icon;
        return (
          <li key={m.mode} className="flex items-center gap-3">
            <span className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-xl", meta.tile)}>
              <Icon className="size-[18px]" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-body font-medium text-fg">{meta.label}</span>
                <span className="shrink-0 text-small text-fg-muted">
                  <span className="font-semibold text-fg tabular-nums">{m.count}</span>
                  {m.avgScore != null && <span className="text-fg-subtle"> · avg {m.avgScore}</span>}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-3" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${(m.count / max) * 100}%` }} />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Recap({ recap }: { recap: Data["recap"] }) {
  const stats = [
    { label: "Sessions", value: String(recap.sessions) },
    { label: "Solved", value: `${recap.solved}`, sub: `of ${recap.questions} answered` },
    { label: "Time", value: formatMinutes(recap.minutes * 60) },
    { label: "Active days", value: `${recap.activeDays}`, sub: `goal ${recap.goal}` },
  ];
  const quiet = recap.questions === 0 && recap.sessions === 0;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-1 border-b border-line px-5 py-4 sm:flex-row sm:items-baseline sm:justify-between sm:px-6">
        <h2 id="recap-title" className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
          Your week
        </h2>
        <p className="text-small text-fg-muted">
          {shortDay(recap.from)} – {shortDay(recap.to)} · all roles
        </p>
      </div>
      {quiet ? (
        <div className="flex flex-col items-start gap-3 px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-body text-fg-muted">A quiet week so far. Fifteen minutes today is enough to get going again.</p>
          {recap.suggestion && (
            <Button asChild variant="secondary" size="sm">
              <Link href={recap.suggestion.href}>
                {recap.suggestion.label}
                <ArrowRight />
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-6 px-5 py-5 sm:px-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            {stats.map((s) => (
              <div key={s.label}>
                <dt className="text-caption text-fg-muted">{s.label}</dt>
                <dd className="mt-0.5 text-title-sm font-semibold tracking-[-0.02em] text-fg">{s.value}</dd>
                {s.sub && <dd className="text-caption text-fg-subtle">{s.sub}</dd>}
              </div>
            ))}
          </dl>
          <div className="grid gap-5 sm:grid-cols-2">
            <RecapList title="Went well" empty="Nothing solved yet this week." rows={recap.strongest} />
            <RecapList title="Needs work" empty="No weak spots showed up this week." rows={recap.needsWork} />
          </div>
          <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-small text-fg-muted">
              {recap.best ? (
                <>
                  Best session:{" "}
                  <Link href={`/report/${recap.best.id}`} className="font-medium text-accent underline-offset-4 hover:underline">
                    {MODE_META[recap.best.mode].label}, {recap.best.overall}/100
                  </Link>
                </>
              ) : (
                "Finish a session to get a scored report."
              )}
            </p>
            {recap.suggestion && (
              <Button asChild variant="secondary" size="sm">
                <Link href={recap.suggestion.href}>
                  Next: {recap.suggestion.label}
                  <ArrowRight />
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function RecapList({ title, empty, rows }: { title: string; empty: string; rows: { label: string; solved: number; attempts: number }[] }) {
  return (
    <div>
      <h3 className="text-small font-semibold text-fg">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-1.5 text-small text-fg-subtle">{empty}</p>
      ) : (
        <ul className="mt-1.5 flex flex-col gap-1">
          {rows.map((r) => (
            <li key={r.label} className="flex items-baseline justify-between gap-3 text-small">
              <span className="text-fg">{r.label}</span>
              <span className="shrink-0 text-fg-muted tabular-nums">
                {r.solved}/{r.attempts} solved
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ProgressView({ data }: { data: Data }) {
  const { totals, skill, habit } = data;
  const hasRole = totals.sessions > 0;
  const anyActivity = habit.totalActiveDays > 0 || data.roles.some((r) => r.sessions > 0);
  const formats = data.modes.filter((m) => m.count > 0).length;
  const skillPoints = skill.points.map((p, idx) => ({ idx, day: p.day, level: p.level, mode: p.mode, questions: p.questions }));
  const readinessPoints = data.readiness.map((p, idx) => ({ idx, day: p.day, overall: p.overall, readiness: p.readiness, mode: p.mode }));
  const weeks = data.weeklyTime.map((w, idx) => ({ idx, weekStart: w.weekStart, minutes: w.minutes }));

  return (
    <div className="pm-viz flex flex-col gap-10 sm:gap-12">
      <TimeZoneSync />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-display-sm font-semibold tracking-[-0.04em] text-fg sm:text-display">Progress</h1>
          <p className="mt-2 text-body-lg text-fg-muted">
            How your <span className="text-fg">{data.roleLabel}</span> prep is going, and what to do next.
          </p>
        </div>
        <RoleSwitcher value={data.roleId} roles={data.roles} />
      </header>

      {/* today: challenge (this role) + habit (all roles) */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="flex flex-col gap-4">
          <section aria-label="Today's challenge">
            <Card className="relative overflow-hidden p-5 sm:p-6">
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.14] [mask-image:radial-gradient(60%_90%_at_100%_0%,black,transparent)] dark:opacity-20"
                aria-hidden
              >
                <div className="mesh" />
              </div>
              <div className="relative">
                <ChallengeBody challenge={data.challenge} />
              </div>
            </Card>
          </section>
          {hasRole && (
            <section aria-label={`${data.roleLabel} at a glance`}>
              <dl className="grid grid-cols-2 gap-3">
                <StatTile label="Sessions" value={totals.sessions} sub={`${formats} format${formats === 1 ? "" : "s"}`} />
                <StatTile label="Questions solved" value={totals.solved} sub={`of ${totals.questions} answered`} />
                <StatTile
                  label="Time practiced"
                  value={formatMinutes(totals.seconds)}
                  sub={`${formatMinutes(totals.secondsThisWeek)} this week`}
                />
                <StatTile
                  label="Your level"
                  value={skill.current != null ? levelName(skill.current) : "—"}
                  sub={levelSub(skill.current, skill.change)}
                />
              </dl>
            </section>
          )}
        </div>

        <section aria-labelledby="habit-title">
          <Card className="flex flex-col gap-5 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 id="habit-title" className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
                Streak
              </h2>
              <GoalPicker value={habit.goal.daysPerWeek} />
            </div>
            <StreakFigure habit={habit} />
            <GoalLine habit={habit} />
            <div className="border-t border-line pt-5">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h3 className="text-small font-semibold text-fg">Last 20 weeks</h3>
                <span className="text-caption text-fg-subtle">
                  {habit.totalActiveDays} active day{habit.totalActiveDays === 1 ? "" : "s"} · all roles
                </span>
              </div>
              <StreakCalendar days={habit.days} />
            </div>
          </Card>
        </section>
      </div>

      {!hasRole ? (
        <FirstSessionInvite
          roleLabel={data.roleLabel}
          href={anyActivity ? data.challenge.href : practiceHref({ role: data.roleId, difficulty: "adaptive" })}
        />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              id="level-title"
              title="Your level"
              sub="The question level you handle about half the time, session by session."
              legend={
                <span className="inline-flex items-center gap-2 text-caption text-fg-muted">
                  <span className="h-3 w-5 rounded-[3px] bg-[var(--viz-band)] ring-1 ring-line ring-inset" aria-hidden />
                  Interview-ready range for {skill.band.label.toLowerCase()}
                </span>
              }
            >
              {skillPoints.length > 0 ? (
                <SkillChart points={skillPoints} band={skill.band} />
              ) : (
                <ChartEmpty>Answer a few questions to see your level here.</ChartEmpty>
              )}
            </ChartCard>
            <ChartCard id="readiness-title" title="Readiness" sub="Overall score of each finished session, against the interview-ready bar.">
              {readinessPoints.length > 0 ? (
                <ReadinessChart points={readinessPoints} />
              ) : (
                <ChartEmpty>Finish a session to see your readiness here.</ChartEmpty>
              )}
            </ChartCard>
          </div>

          <section aria-labelledby="topics-title">
            <SectionHeader
              id="topics-title"
              title="Topics"
              sub="How likely you are to solve a question at your target level. Tap a topic to practice it."
              aside={<HeatLegend />}
            />
            <Card className="p-4 sm:p-5">
              <TopicHeatmap topics={data.topics} />
            </Card>
          </section>

          <section aria-labelledby="next-title">
            <SectionHeader id="next-title" title="What to do next" />
            <NextSteps steps={data.next} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard id="time-title" title="Time practiced" sub="Minutes per week, last 8 weeks.">
              {weeks.some((w) => w.minutes > 0) ? (
                <WeeklyTimeChart weeks={weeks} />
              ) : (
                <ChartEmpty>No practice time in the last 8 weeks.</ChartEmpty>
              )}
            </ChartCard>
            <ChartCard id="modes-title" title="Sessions by format" sub="What you've practiced, with the average score of finished ones.">
              <ModeBars modes={data.modes} />
            </ChartCard>
          </div>
        </>
      )}

      {anyActivity && (
        <section aria-labelledby="recap-title">
          <Recap recap={data.recap} />
        </section>
      )}

      {!anyActivity && (
        <p className="flex items-center justify-center gap-2 text-small text-fg-subtle">
          <ChartLineUp className="size-4" aria-hidden />
          Charts, topics and your weekly recap appear here as you practice.
        </p>
      )}
    </div>
  );
}
