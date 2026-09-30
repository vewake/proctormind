import * as React from "react";
import {
  Brain,
  CircleCheck,
  Clock,
  Eye,
  Fire,
  Lightbulb,
  ListChecks,
  MessageSquareText,
  Quote,
  ShieldAlert,
  Target,
  TrendingUp,
} from "@/components/icons";
import { MODE_META } from "@/components/interview/meta";
import { Card } from "@/components/ui/card";
import { Eyebrow } from "@/components/ui/misc";
import { rolePreset } from "@/lib/roles";
import { cn } from "@/lib/utils";
import {
  PRACTICE_DIFFICULTIES,
  type InterviewReport,
  type PracticeReport,
  type ReportDimension,
} from "@/lib/types";
import { ScoreRing } from "./score-ring";
import {
  DIFFICULTY_LABEL,
  KIND_LABEL,
  PROCTOR_LABEL,
  READINESS_META,
  TONE_CLASSES,
  formatDuration,
  formatShortDuration,
  modeLabel,
  scoreTone,
  type ScoreTone,
} from "./format";
import { topicLabel } from "./practice-links";

export function SectionHeading({ id, eyebrow, title }: { id?: string; eyebrow: string; title: string }) {
  return (
    <div className="mb-5 flex flex-col gap-1.5 sm:mb-6">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 id={id} className="text-title font-semibold tracking-[-0.03em] text-balance text-fg">
        {title}
      </h2>
    </div>
  );
}

/** A soft chip whose text stays AA-readable on its tint (uses the *-fg text tokens). */
export function Pill({
  tone = "neutral",
  className,
  children,
}: {
  tone?: ScoreTone;
  className?: string;
  children: React.ReactNode;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-caption font-medium whitespace-nowrap [&_svg]:size-3.5",
        t.soft,
        t.text,
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Meter: the fill carries the band, the track is a lighter step of the same hue. */
export function Meter({
  value,
  tone,
  className,
  label,
}: {
  value: number | null;
  tone?: ScoreTone;
  className?: string;
  label?: string;
}) {
  const t = TONE_CLASSES[tone ?? scoreTone(value)];
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full", t.track, className)}
      role={label ? "meter" : undefined}
      aria-label={label}
      aria-valuemin={label ? 0 : undefined}
      aria-valuemax={label ? 100 : undefined}
      aria-valuenow={label && value != null ? value : undefined}
      aria-hidden={label ? undefined : true}
    >
      <div className={cn("h-full rounded-full", t.fill)} style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </div>
  );
}

// ───────────────────────────── hero ─────────────────────────────

/** Mode chip + role + "date · duration" — the date/duration pair never wraps apart (no stray "·"). */
function HeroMeta({ report, dateLabel, durationSec }: { report: InterviewReport; dateLabel: string; durationSec: number }) {
  const meta = MODE_META[report.mode];
  const ModeIcon = meta?.icon ?? Target;
  const role = report.roleId ? rolePreset(report.roleId).label : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-small text-fg-muted">
      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-caption font-medium", meta?.tile)}>
        <ModeIcon weight="bold" className="size-3.5" aria-hidden />
        {meta?.short ?? modeLabel(report.mode)}
      </span>
      {role && <span className="font-medium text-fg">{role}</span>}
      <span className="whitespace-nowrap">
        {dateLabel}
        <span className="px-1.5 text-fg-subtle" aria-hidden>
          ·
        </span>
        {formatDuration(durationSec)}
      </span>
    </div>
  );
}

function CoachSummary({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div className="mt-8 border-t border-line pt-6">
      <div className="flex items-center gap-2 text-small font-medium text-fg-muted">
        <MessageSquareText className="size-4 text-accent" aria-hidden />
        Coach&apos;s summary
      </div>
      <p className="mt-2.5 max-w-4xl text-lead tracking-[-0.005em] text-pretty text-fg">{text}</p>
    </div>
  );
}

function HeroShell({ children }: { children: React.ReactNode }) {
  return (
    <section className="pm-print-avoid relative overflow-hidden rounded-3xl border border-line bg-surface shadow-soft">
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.22] [mask-image:radial-gradient(70%_80%_at_100%_0%,black,transparent)] dark:opacity-[0.3] print:hidden"
        aria-hidden
      >
        <div className="mesh" />
      </div>
      <div className="relative p-5 sm:p-8 lg:p-10">{children}</div>
    </section>
  );
}

const PAGE_TITLE = "mt-4 text-display-sm font-semibold tracking-[-0.035em] text-balance text-fg sm:text-display";

export function ReportHero({ report, dateLabel }: { report: InterviewReport; dateLabel: string }) {
  const readiness = READINESS_META[report.readiness];
  // one colour story: the ring, the readiness badge and the understanding bar follow the same score bands
  const tone = scoreTone(report.overall);
  const ReadinessIcon = report.readiness === "ready" ? CircleCheck : report.readiness === "not_yet" ? Target : TrendingUp;
  const u = report.understanding;
  return (
    <HeroShell>
      <HeroMeta report={report} dateLabel={dateLabel} durationSec={report.durationSec} />
      <h1 className={PAGE_TITLE}>Your interview report</h1>

      <div className="mt-8 grid items-center gap-8 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-12">
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-7 lg:flex-col lg:gap-4">
          <ScoreRing value={report.overall} label="Overall" tone={tone} />
          <div className="flex flex-col items-center text-center sm:items-start sm:text-left lg:items-center lg:text-center">
            <Pill tone={tone} className="px-3 py-1 text-small">
              <ReadinessIcon weight={report.readiness === "ready" ? "fill" : "bold"} aria-hidden />
              {readiness.label}
            </Pill>
            <p className="mt-2 max-w-[15rem] text-small text-pretty text-fg-muted">{readiness.blurb}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface/80 p-5 backdrop-blur-sm sm:p-6">
          <div className="flex items-center gap-2 text-small font-medium text-fg-muted">
            <Brain className="size-4 text-accent" aria-hidden />
            Understanding
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-display-lg font-semibold tracking-[-0.045em] text-fg tabular-nums">{u.score}</span>
            <span className="text-body text-fg-subtle">/100</span>
          </div>
          <Meter value={u.score} className="mt-4" />
          <p className="mt-4 text-body text-pretty text-fg-muted">{u.explanation}</p>
        </div>
      </div>

      <CoachSummary text={report.narrative} />
    </HeroShell>
  );
}

// ───────────────────────────── practice hero ─────────────────────────────

function Stat({
  label,
  value,
  unit,
  sub,
  icon: Icon,
}: {
  label: string;
  value: React.ReactNode;
  unit?: string;
  sub?: string | null;
  icon: typeof Clock;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-line bg-surface/80 p-4 backdrop-blur-sm sm:p-5">
      <dt className="flex items-center gap-1.5 text-caption font-medium text-fg-muted">
        <Icon className="size-3.5 text-fg-subtle" aria-hidden />
        {label}
      </dt>
      <dd className="mt-2 flex items-baseline gap-1">
        <span className="text-display-sm font-semibold tracking-[-0.04em] text-fg tabular-nums">{value}</span>
        {unit && <span className="text-small text-fg-subtle">{unit}</span>}
      </dd>
      {sub && <dd className="mt-1 truncate text-caption text-fg-muted">{sub}</dd>}
    </div>
  );
}

export function PracticeHero({
  report,
  practice,
  dateLabel,
}: {
  report: InterviewReport;
  practice: PracticeReport;
  dateLabel: string;
}) {
  const p = practice;
  const help = [
    p.hintsUsed ? `${p.hintsUsed} hint${p.hintsUsed === 1 ? "" : "s"}` : null,
    p.solutionsViewed ? `${p.solutionsViewed} solution${p.solutionsViewed === 1 ? "" : "s"} viewed` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <HeroShell>
      <HeroMeta report={report} dateLabel={dateLabel} durationSec={p.activeSec || report.durationSec} />
      <h1 className={PAGE_TITLE}>Your practice session</h1>
      <p className="mt-2 text-body-lg text-pretty text-fg-muted">
        {PRACTICE_DIFFICULTIES[p.settings.difficulty].label} level
        {p.settings.topics.length > 0 && <> · {p.settings.topics.map(topicLabel).join(", ")}</>}
      </p>

      <dl className="mt-7 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          icon={CircleCheck}
          label="Solved"
          value={p.solved}
          unit={p.attempted ? `of ${p.attempted} tried` : undefined}
          sub={help || (p.attempted ? "No hints needed" : null)}
        />
        <Stat icon={Target} label="Accuracy" value={p.attempted ? p.accuracy : "—"} unit={p.attempted ? "%" : undefined} sub="Average score per question" />
        <Stat icon={Fire} label="Best streak" value={p.bestStreak} unit="in a row" />
        <Stat icon={Clock} label="Active time" value={formatDuration(p.activeSec)} />
      </dl>

      <div className="mt-4 flex flex-col gap-1.5 rounded-2xl bg-accent-soft/60 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-3 sm:px-5">
        <span className="inline-flex shrink-0 items-center gap-1.5 text-small font-semibold text-fg">
          <TrendingUp className="size-4 text-accent" aria-hidden />
          {p.level.label}
        </span>
        <span className="text-small text-pretty text-fg-muted">{p.level.note}</span>
      </div>

      <CoachSummary text={report.narrative} />
    </HeroShell>
  );
}

/** Topic bars + by type / by difficulty for a practice session. */
export function PracticeBreakdown({ practice }: { practice: PracticeReport }) {
  const p = practice;
  if (p.attempted === 0) return null;
  const rate = (s: number, a: number) => (a ? Math.round((s / a) * 100) : 0);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Card className="pm-print-avoid p-5 sm:p-6">
        <h3 className="text-body-lg font-semibold tracking-[-0.01em] text-fg">By topic</h3>
        {p.byTopic.length ? (
          <ul className="mt-4 flex flex-col gap-4">
            {p.byTopic.map((t) => {
              const r = rate(t.solved, t.attempted);
              const avg = formatShortDuration(t.avgSec);
              return (
                <li key={t.topic}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-body font-medium text-fg">{topicLabel(t.topic)}</span>
                    <span className="shrink-0 text-small text-fg-muted tabular-nums">
                      <span className="font-semibold text-fg">{t.solved}</span>/{t.attempted} solved
                      {avg && <span className="hidden sm:inline"> · ~{avg} each</span>}
                    </span>
                  </div>
                  <Meter value={r} className="mt-2" label={`${topicLabel(t.topic)}: ${t.solved} of ${t.attempted} solved`} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-body text-fg-muted">Topic details weren&apos;t recorded for this session.</p>
        )}
      </Card>

      <Card className="pm-print-avoid flex flex-col gap-6 p-5 sm:p-6">
        <MiniTable
          title="By question type"
          rows={p.byKind.map((k) => ({ key: k.kind, label: KIND_LABEL[k.kind] ?? k.kind, solved: k.solved, attempted: k.attempted }))}
        />
        <MiniTable
          title="By difficulty"
          rows={p.byDifficulty.map((d) => ({
            key: String(d.difficulty),
            label: DIFFICULTY_LABEL[d.difficulty] ?? `Level ${d.difficulty}`,
            solved: d.solved,
            attempted: d.attempted,
          }))}
        />
      </Card>
    </div>
  );
}

function MiniTable({ title, rows }: { title: string; rows: { key: string; label: string; solved: number; attempted: number }[] }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="text-body-lg font-semibold tracking-[-0.01em] text-fg">{title}</h3>
      <ul className="mt-3 flex flex-col divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 py-2 text-body">
            <span className="text-fg">{r.label}</span>
            <span className="flex items-center gap-2.5">
              <span className="text-small text-fg-muted tabular-nums">
                <span className="font-semibold text-fg">{r.solved}</span>/{r.attempted}
              </span>
              <Meter value={r.attempted ? (r.solved / r.attempted) * 100 : 0} className="w-14" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────────── scores ─────────────────────────────

/** Measured dimensions only; understanding already leads the interview hero. */
export function scoredDimensions(dimensions: ReportDimension[], includeUnderstanding = false) {
  return dimensions.filter(
    (d): d is ReportDimension & { score: number } => d.score != null && (includeUnderstanding || d.key !== "understanding"),
  );
}

export function ScoreGrid({ dimensions, includeUnderstanding }: { dimensions: ReportDimension[]; includeUnderstanding?: boolean }) {
  const rows = scoredDimensions(dimensions, includeUnderstanding);
  if (rows.length === 0) return null;
  return (
    <Card className="pm-print-avoid p-5 sm:p-6">
      <ul className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
        {rows.map((d) => (
          <li key={d.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-body font-medium text-fg">{d.label}</span>
              <span className="text-body-lg font-semibold text-fg tabular-nums">
                {d.score}
                <span className="text-caption font-normal text-fg-subtle">/100</span>
              </span>
            </div>
            <Meter value={d.score} className="mt-2" label={`${d.label} score`} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ───────────────────────────── delivery ─────────────────────────────

function paceNote(wpm: number) {
  if (wpm < 100) return "A little slow";
  if (wpm <= 170) return "Comfortable pace";
  return "A little fast";
}
function fillerNote(f: number) {
  if (f <= 2) return "Very few";
  if (f <= 5) return "Some, not distracting";
  return "Try a pause instead";
}
function confidenceNote(c: number) {
  if (c >= 70) return "You sounded sure";
  if (c >= 45) return "Mostly steady";
  return "Often unsure";
}

/** Up to three plain numbers from the spoken answers; empty when the candidate didn't speak. */
export function deliveryStats(voice: InterviewReport["voice"]) {
  if (voice.samples === 0) return [];
  return [
    { label: "Pace", value: voice.avgWpm, unit: "words/min", note: voice.avgWpm != null ? paceNote(voice.avgWpm) : null },
    {
      label: "Filler words",
      value: voice.fillerPerMin,
      unit: "per min",
      note: voice.fillerPerMin != null ? fillerNote(voice.fillerPerMin) : null,
    },
    {
      label: "Confidence",
      value: voice.avgConfidence,
      unit: "/100",
      note: voice.avgConfidence != null ? confidenceNote(voice.avgConfidence) : null,
    },
  ].filter((s) => s.value != null);
}

export function DeliveryPanel({ voice }: { voice: InterviewReport["voice"] }) {
  const stats = deliveryStats(voice);
  if (stats.length === 0) return null;
  return (
    <Card className="pm-print-avoid p-5 sm:p-6">
      <h3 className="text-body-lg font-semibold tracking-[-0.01em] text-fg">How you sounded</h3>
      <dl className="mt-4 grid gap-5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-line">
        {stats.map((s) => (
          <div key={s.label} className="sm:px-6 sm:first:pl-0 sm:last:pr-0">
            <dt className="text-caption text-fg-muted">{s.label}</dt>
            <dd className="mt-1 flex items-baseline gap-1">
              <span className="text-title font-semibold tracking-[-0.03em] text-fg tabular-nums">{s.value}</span>
              <span className="text-caption text-fg-subtle">{s.unit}</span>
            </dd>
            {s.note && <dd className="mt-1 text-caption text-fg-muted">{s.note}</dd>}
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** One line, and only when something was actually flagged. */
export function IntegrityLine({ integrity }: { integrity: InterviewReport["integrity"] }) {
  if (integrity.events.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-small text-fg-muted">
      <ShieldAlert className="size-4 shrink-0 text-warning-fg" aria-hidden />
      <span className="font-medium text-fg">Noted during the session:</span>
      <span>{integrity.events.map((e) => `${PROCTOR_LABEL[e.type] ?? e.type} × ${e.count}`).join(" · ")}</span>
    </p>
  );
}

// ───────────────────────────── coaching ─────────────────────────────

export function InsightCards({ report }: { report: InterviewReport }) {
  const practice = report.mode === "practice";
  const cards = [
    {
      key: "strengths",
      title: practice ? "Going well" : "Strengths",
      icon: CircleCheck,
      iconCls: "bg-success-soft text-success-fg",
      items: report.strengths,
      ordered: false,
    },
    {
      key: "weaknesses",
      title: practice ? "Needs more reps" : "To improve",
      icon: TrendingUp,
      iconCls: "bg-warning-soft text-warning-fg",
      items: report.weaknesses,
      ordered: false,
    },
    { key: "next", title: "Next steps", icon: ListChecks, iconCls: "bg-accent-soft text-accent", items: report.recommendations, ordered: true },
  ].filter((c) => c.items.length > 0);
  if (cards.length === 0) return null;
  return (
    <div className={cn("grid gap-4", cards.length === 3 ? "lg:grid-cols-3" : cards.length === 2 && "md:grid-cols-2")}>
      {cards.map((c) => {
        const Icon = c.icon;
        const List = c.ordered ? "ol" : "ul";
        return (
          <div key={c.key} className="pm-print-avoid flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
            <div className="flex items-center gap-2.5">
              <span className={cn("inline-flex size-8 items-center justify-center rounded-xl", c.iconCls)}>
                <Icon className="size-[18px]" aria-hidden />
              </span>
              <h3 className="text-body-lg font-semibold tracking-[-0.01em] text-fg">{c.title}</h3>
            </div>
            <List className="mt-4 flex flex-col gap-3">
              {c.items.map((text, i) => (
                <li key={i} className="flex gap-3 text-body">
                  {c.ordered ? (
                    <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-2 text-micro font-semibold text-fg tabular-nums ring-1 ring-line">
                      {i + 1}
                    </span>
                  ) : (
                    <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
                  )}
                  <span className="text-pretty text-fg">{text}</span>
                </li>
              ))}
            </List>
          </div>
        );
      })}
    </div>
  );
}

export function HighlightCards({ highlights }: { highlights: InterviewReport["highlights"] }) {
  if (highlights.length === 0) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {highlights.map((h, i) => (
        <figure key={i} className="pm-print-avoid flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
          <Quote weight="fill" className="size-5 text-accent/70" aria-hidden />
          <blockquote className="mt-3 flex-1 text-body-lg tracking-[-0.005em] text-pretty text-fg">&ldquo;{h.text}&rdquo;</blockquote>
          <figcaption className="mt-4 border-t border-line pt-3 text-small text-pretty text-fg-muted">
            <span className="font-medium text-fg">{h.role === "candidate" ? "You" : "Interviewer"}</span>
            <span className="text-fg-subtle"> · </span>
            {h.note}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

/** Hints / solution / time chips for one question (practice rows, and time everywhere when known). */
export function HelpChips({ hints, solution, timeSec }: { hints: number; solution: boolean; timeSec: number | null | undefined }) {
  const time = formatShortDuration(timeSec);
  if (!hints && !solution && !time) return null;
  return (
    <>
      {hints > 0 && (
        <Pill tone="warning">
          <Lightbulb weight="bold" aria-hidden />
          {hints} hint{hints === 1 ? "" : "s"}
        </Pill>
      )}
      {solution && (
        <Pill tone="neutral">
          <Eye weight="bold" aria-hidden />
          Solution viewed
        </Pill>
      )}
      {time && (
        <span className="inline-flex items-center gap-1 text-caption text-fg-muted tabular-nums">
          <Clock className="size-3.5 text-fg-subtle" aria-hidden />
          {time}
        </span>
      )}
    </>
  );
}
