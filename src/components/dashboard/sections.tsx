import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  ChartLineUp,
  ChevronRight,
  Clock,
  Lightbulb,
  TrendingUp,
} from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MODE_META } from "@/components/interview/meta";
import { MOCK_MODES } from "@/components/interview/lobby/setup-params";
import { READINESS_META, formatDuration, prettyTopic } from "@/components/report/format";
import { practiceTopic, rolePreset } from "@/lib/roles";
import { INTERVIEW_MODES, PRACTICE_DIFFICULTIES, type RoleId } from "@/lib/types";
import { cn, formatDate, formatRelative } from "@/lib/utils";
import type { DashboardData, DashboardSession } from "@/server/report/dashboard";

export function SectionTitle({ id, children, aside }: { id?: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
        {children}
      </h2>
      {aside && <span className="text-caption text-fg-subtle">{aside}</span>}
    </div>
  );
}

/** Label for a topic from a report (a practice topic id or a tag). */
export function topicLabel(topic: string): string {
  const t = topic.trim();
  // short algorithm acronyms ("bfs", "lru") read as words otherwise
  if (/^(bfs|dfs|lru|lfu|bst|dag|mst)$/i.test(t)) return t.toUpperCase();
  return practiceTopic(t)?.label ?? prettyTopic(t);
}

// ───────────────────────────── in progress ─────────────────────────────

export function ActiveBanner({ active }: { active: DashboardData["active"] }) {
  if (active.length === 0) return null;
  const a = active[0];
  const practice = a.mode === "practice";
  const title = practice ? "Your practice session is still open" : `Your ${MODE_META[a.mode].short} is still in progress`;
  const detail = practice
    ? `${a.answered} answered`
    : `${a.answered} of ${a.total} question${a.total === 1 ? "" : "s"} done`;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-accent/25 bg-accent-soft px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="relative mt-[7px] flex size-2.5 shrink-0" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
          <span className="relative inline-flex size-2.5 rounded-full bg-accent" />
        </span>
        <div className="min-w-0">
          <p className="text-body font-medium text-pretty text-fg">
            {title}
            {active.length > 1 && <span className="font-normal text-fg-muted"> (+{active.length - 1} more)</span>}
          </p>
          <p className="mt-0.5 text-small text-fg-muted">
            Started {formatRelative(a.startedAt)} · {detail}
          </p>
        </div>
      </div>
      <Button asChild size="sm" className="self-start sm:self-auto">
        <Link href={`/interview/${a.id}`}>
          Resume
          <ArrowRight />
        </Link>
      </Button>
    </div>
  );
}

// ───────────────────────────── next up ─────────────────────────────

/** Coaching from the latest report, with a one-click follow-up. */
export function NextUp({ nextUp }: { nextUp: NonNullable<DashboardData["nextUp"]> }) {
  const step = nextUp.nextSteps[0];
  return (
    <Card className="flex flex-col p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="inline-flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Lightbulb weight="duotone" className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-body font-semibold text-fg">Next up</h2>
          <p className="truncate text-caption text-fg-muted">
            From your {MODE_META[nextUp.mode].short.toLowerCase()} ·{" "}
            {formatDate(nextUp.startedAt, { month: "short", day: "numeric" })}
          </p>
        </div>
      </div>
      {nextUp.recommendations.length > 0 ? (
        <ol className="mt-5 flex flex-col gap-3">
          {nextUp.recommendations.map((r, i) => (
            <li key={i} className="flex gap-3 text-small leading-relaxed text-fg">
              <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-micro font-semibold text-fg-muted tabular-nums">
                {i + 1}
              </span>
              <span className="min-w-0 text-pretty">{r}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-5 text-small text-fg-muted">Your report has the details of what went well and what to work on.</p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
        {step && (
          <Button asChild variant="secondary" size="sm">
            <Link href={step.href}>
              {step.label}
              <ArrowRight />
            </Link>
          </Button>
        )}
        <Button asChild variant="ghost" size="sm">
          <Link href={`/report/${nextUp.interviewId}`}>View report</Link>
        </Button>
      </div>
    </Card>
  );
}

// ───────────────────────────── mock interviews ─────────────────────────────

/** Timed formats as compact rows (every timed mode in MODE_META). */
export function MockInterviews({ variant = "tiles" }: { variant?: "tiles" | "card" }) {
  const rows = MOCK_MODES.map((m) => {
    const meta = MODE_META[m];
    const Icon = meta.icon;
    return (
      <Link
        key={m}
        href={`/interview/new?mode=${m}`}
        className={cn(
          "group flex items-center gap-3.5 transition-colors",
          variant === "tiles"
            ? "rounded-2xl border border-line bg-surface p-4 shadow-soft transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift"
            : "-mx-2 rounded-xl px-2 py-2.5 hover:bg-surface-2",
        )}
      >
        <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl", meta.tile)}>
          <Icon weight="duotone" className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold tracking-[-0.01em] text-fg">{INTERVIEW_MODES[m].label}</span>
          <span className="mt-0.5 block truncate text-caption text-fg-muted">{meta.expect}</span>
        </span>
        <ArrowRight
          className="size-4 shrink-0 text-fg-subtle transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:text-fg"
          aria-hidden
        />
      </Link>
    );
  });

  if (variant === "card") {
    return (
      <Card className="flex flex-col p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-surface-2 text-fg-muted">
            <Clock weight="duotone" className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-body font-semibold text-fg">Mock interviews</h2>
            <p className="text-caption text-fg-muted">Timed, like the real thing, with a full report.</p>
          </div>
        </div>
        <div className="mt-4 flex flex-col">{rows}</div>
      </Card>
    );
  }
  return (
    <section aria-labelledby="mock-title">
      <SectionTitle id="mock-title" aside="Timed · full report">
        Mock interviews
      </SectionTitle>
      <div className={cn("grid gap-3", MOCK_MODES.length % 2 === 1 && MOCK_MODES.length > 1 ? "md:grid-cols-3" : "md:grid-cols-2")}>
        {rows}
      </div>
    </section>
  );
}

// ───────────────────────────── stats ─────────────────────────────

function Stat({ label, value, unit, detail }: { label: string; value: React.ReactNode; unit?: string; detail?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <dt className="text-caption font-medium text-fg-muted">{label}</dt>
      <dd className="flex min-w-0 items-baseline gap-1">
        <span className="truncate text-title font-semibold tracking-[-0.03em] text-fg tabular-nums">{value}</span>
        {unit && <span className="text-caption text-fg-subtle">{unit}</span>}
      </dd>
      {detail && <dd className="truncate text-caption text-fg-subtle">{detail}</dd>}
    </div>
  );
}

export function StatStrip({ data }: { data: DashboardData }) {
  const { stats, sessions, weakTopics } = data;
  const delta = stats.trendDelta;
  const focus = weakTopics.slice(0, 2).map((t) => topicLabel(t.topic));
  return (
    <section aria-label="Your numbers">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Sessions"
          value={sessions.length}
          detail={stats.practiceAnswered ? `${stats.practiceSolved} of ${stats.practiceAnswered} practice solved` : `${stats.completed} completed`}
        />
        <Stat
          label="Average score"
          value={stats.avgScore ?? "—"}
          unit={stats.avgScore != null ? "/100" : undefined}
          detail="Mock interviews"
        />
        <Stat
          label="Trend"
          value={
            delta == null ? (
              "—"
            ) : (
              <span
                className={cn(
                  "inline-flex items-center gap-1",
                  delta > 0 ? "text-success-fg" : delta < 0 ? "text-orange-fg" : "text-fg",
                )}
              >
                {delta > 0 && <TrendingUp weight="bold" className="size-5" aria-hidden />}
                {delta > 0 ? `+${delta}` : delta < 0 ? `−${Math.abs(delta)}` : "±0"}
              </span>
            )
          }
          detail={delta == null ? "After two scored mocks" : "vs. earlier mocks"}
        />
        <Stat
          label="Focus areas"
          value={<span className="text-body-lg tracking-[-0.01em]">{focus.length ? focus.join(", ") : "None yet"}</span>}
          detail={focus.length ? "Lowest accuracy so far" : "Shows up after a few answers"}
        />
      </dl>
    </section>
  );
}

// ───────────────────────────── past sessions ─────────────────────────────

function practiceLine(p: NonNullable<DashboardSession["practice"]>): string {
  return `${p.answered} answered · ${p.solved} solved · ${PRACTICE_DIFFICULTIES[p.difficulty].label}`;
}

function SessionOutcome({ s }: { s: DashboardSession }) {
  if (s.timedOut) return <Badge tone="warning">Time ran out</Badge>;
  if (s.practice) return <span className="text-small text-fg-muted tabular-nums">{practiceLine(s.practice)}</span>;
  if (s.overall != null) {
    const r = s.readiness ? READINESS_META[s.readiness] : null;
    return (
      <span className="flex items-center gap-3">
        {r && (
          <Badge tone={r.tone} className="hidden sm:inline-flex">
            {r.label}
          </Badge>
        )}
        <span className="flex items-baseline gap-0.5">
          <span className="text-lead font-semibold tracking-[-0.02em] text-fg tabular-nums">{s.overall}</span>
          <span className="text-micro text-fg-subtle">/100</span>
        </span>
      </span>
    );
  }
  return <span className="text-small text-fg-subtle">{s.status === "abandoned" ? "Ended early" : "View report"}</span>;
}

export function RecentSessions({ sessions, profileRoleId }: { sessions: DashboardData["sessions"]; profileRoleId: RoleId }) {
  const rows = sessions.slice(0, 8);
  return (
    <section aria-labelledby="sessions-title">
      <SectionTitle
        id="sessions-title"
        aside={sessions.length > rows.length ? `Latest ${rows.length} of ${sessions.length}` : undefined}
      >
        Past sessions
      </SectionTitle>
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {rows.map((s) => {
            const meta = MODE_META[s.mode];
            const Icon = meta.icon;
            const bits = [
              formatDate(s.startedAt, { month: "short", day: "numeric", year: "numeric" }),
              s.durationSec >= 60 ? formatDuration(s.durationSec) : null,
              s.roleId !== profileRoleId ? rolePreset(s.roleId).label : null,
            ].filter(Boolean);
            return (
              <li key={s.id}>
                <Link
                  href={s.timedOut ? `/interview/${s.id}` : `/report/${s.id}`}
                  className="group flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-surface-2/60 sm:px-5"
                >
                  <span className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-xl", meta.tile)}>
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-medium text-fg">{meta.short}</span>
                    <span className="block truncate text-caption text-fg-muted">
                      {bits.join(" · ")}
                      {s.practice && <span className="sm:hidden"> · {s.practice.solved}/{s.practice.answered} solved</span>}
                    </span>
                  </span>
                  <span className={cn("shrink-0", s.practice && !s.timedOut && "max-sm:hidden")}>
                    <SessionOutcome s={s} />
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

/** Before the first session: what will show up here, and the two ways to begin. */
export function EmptyHistory() {
  return (
    <Card className="relative overflow-hidden px-6 py-10 sm:px-10 sm:py-12">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-dots opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
      <div className="relative mx-auto flex max-w-md flex-col items-center text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-fg-muted ring-1 ring-line">
          <ChartLineUp weight="duotone" className="size-6" aria-hidden />
        </span>
        <h2 className="mt-5 text-title-sm font-semibold tracking-[-0.02em] text-fg">Your progress starts here</h2>
        <p className="mt-2 text-body text-pretty text-fg-muted">
          Every session leaves a report: what you got right, how well you explained it, and what to practice next.
          Start with a quick practice, or take a timed mock when you&apos;re ready.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <Button asChild variant="secondary">
            <Link href="/interview/new?mode=technical">
              Take a mock interview
              <ArrowUpRight />
            </Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}
