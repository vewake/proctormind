import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, RotateCcw, Target } from "@/components/icons";
import { MODE_META } from "@/components/interview/meta";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Logo } from "@/components/ui/logo";
import type { InterviewReport, PracticeReport } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { modeLabel } from "./format";
import { ItemCard } from "./item-card";
import { practiceHref, practiceTopicForContent, sessionHref, topicLabel } from "./practice-links";
import { PrintButton } from "./print-button";
import {
  DeliveryPanel,
  HighlightCards,
  InsightCards,
  IntegrityLine,
  PracticeBreakdown,
  PracticeHero,
  ReportHero,
  ScoreGrid,
  SectionHeading,
  deliveryStats,
  scoredDimensions,
} from "./sections";
import type { ReportItemExtras } from "./types";

export interface ReportViewProps {
  report: InterviewReport;
  extras: Record<string, ReportItemExtras>;
  dateLabel: string;
  /** rendered above the hero (e.g. the onsite-loop banner); may render nothing */
  banner?: React.ReactNode;
  /** extra header actions next to "Save as PDF" (share / replay) */
  headerActions?: React.ReactNode;
  /** show bookmark buttons + saved notes on questions (owner's own report only — never the public share view) */
  savable?: boolean;
}

/** The full report document. Pure view — the page loads (and cleans) the data. */
export function ReportView({ report, extras, dateLabel, banner, headerActions, savable = false }: ReportViewProps) {
  const practice = report.mode === "practice" && report.practice ? report.practice : null;
  const hasScores =
    scoredDimensions(report.dimensions, !!practice).length > 0 ||
    deliveryStats(report.voice).length > 0 ||
    (!practice && report.integrity.events.length > 0);
  const hasCoaching = report.strengths.length + report.weaknesses.length + report.recommendations.length > 0;

  const scores = hasScores && (
    <section aria-labelledby="scores-title">
      <SectionHeading
        id="scores-title"
        eyebrow={practice ? "Skills" : "Breakdown"}
        title={practice ? "Skills this session" : "Where you stand"}
      />
      <div className="flex flex-col gap-4">
        <ScoreGrid dimensions={report.dimensions} includeUnderstanding={!!practice} />
        <DeliveryPanel voice={report.voice} />
        {/* practice is not proctored — no integrity line */}
        {!practice && <IntegrityLine integrity={report.integrity} />}
      </div>
    </section>
  );

  return (
    <div className="pm-report flex flex-col gap-12 sm:gap-16">
      <div className="flex flex-col gap-5">
        <div data-print-hide className="flex items-center justify-between gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-full text-small font-medium text-fg-muted transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Dashboard
          </Link>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
            {headerActions}
            {/* phones rarely print; keeps the row from overflowing at 390 px */}
            <PrintButton variant="ghost" size="sm" className="hidden sm:inline-flex" />
          </div>
        </div>
        <div className="hidden items-center justify-between border-b border-line pb-4 print:flex">
          <Logo />
          <span className="text-caption text-fg-muted">
            {MODE_META[report.mode]?.short ?? modeLabel(report.mode)} · {dateLabel}
          </span>
        </div>
        {banner}
        {practice ? (
          <PracticeHero report={report} practice={practice} dateLabel={dateLabel} />
        ) : (
          <ReportHero report={report} dateLabel={dateLabel} />
        )}
      </div>

      {practice && practice.attempted > 0 && (
        <section aria-labelledby="topics-title">
          <SectionHeading id="topics-title" eyebrow="Breakdown" title="How each topic went" />
          <PracticeBreakdown practice={practice} />
        </section>
      )}

      {!practice && scores}

      <section aria-labelledby="questions-title">
        <SectionHeading id="questions-title" eyebrow="Question by question" title="How each one went" />
        <div className="flex flex-col gap-3">
          {report.items.length > 0 ? (
            report.items.map((item) => (
              <ItemCard
                key={item.itemId}
                item={item}
                extras={extras[item.itemId]}
                practice={!!practice}
                interviewId={report.interviewId}
                savable={savable}
              />
            ))
          ) : (
            <Card className="p-6 text-body text-fg-muted">No questions were answered in this session.</Card>
          )}
        </div>
      </section>

      {hasCoaching && (
        <section aria-labelledby="coach-title">
          <SectionHeading
            id="coach-title"
            eyebrow="Coaching"
            title={practice ? "What's working, what needs reps" : "What to keep, what to work on"}
          />
          <InsightCards report={report} />
        </section>
      )}

      {practice && scores}

      {report.highlights.length > 0 && (
        <section aria-labelledby="moments-title">
          <SectionHeading id="moments-title" eyebrow="In your words" title="Moments that mattered" />
          <HighlightCards highlights={report.highlights} />
        </section>
      )}

      {practice ? <KeepPracticing practice={practice} /> : <NextSession report={report} />}

      <p className="hidden text-micro text-fg-subtle print:block">
        ProctorMind · {formatDate(report.generatedAt, { month: "long", day: "numeric", year: "numeric" })}
      </p>
    </div>
  );
}

function CtaShell({ children }: { children: React.ReactNode }) {
  return (
    <section
      data-print-hide
      className="relative overflow-hidden rounded-3xl border border-line bg-surface p-6 shadow-soft sm:p-8"
    >
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.14] [mask-image:radial-gradient(60%_90%_at_0%_100%,black,transparent)] dark:opacity-20"
        aria-hidden
      >
        <div className="mesh" />
      </div>
      <div className="relative">{children}</div>
    </section>
  );
}

const KEEP = "Keep practicing · ";

/** Practice: one primary "Keep practicing" (suggested level + weakest topics) and the other next steps as links. */
function KeepPracticing({ practice }: { practice: PracticeReport }) {
  const [primary, ...rest] = practice.nextSteps;
  const href = primary?.href ?? practiceHref({ difficulty: practice.level.suggested, kinds: practice.settings.kinds });
  return (
    <CtaShell>
      <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h2 className="text-title-sm font-semibold tracking-[-0.025em] text-fg">Keep practicing</h2>
          <p className="mt-1 text-body text-pretty text-fg-muted">
            {primary
              ? primary.label.startsWith(KEEP)
                ? `Next up: ${primary.label.slice(KEEP.length)} level`
                : `Next up: ${primary.label.replace(/^Practice /, "")}`
              : practice.level.note}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href={href}>
              <Target />
              Keep practicing
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/dashboard">Back to dashboard</Link>
          </Button>
        </div>
      </div>
      {rest.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-2 border-t border-line pt-5">
          {rest.map((s) => (
            <li key={s.href}>
              <Link
                href={s.href}
                className="group inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-small font-medium text-fg transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {s.label}
                <ArrowRight className="size-3.5 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </CtaShell>
  );
}

/** Mock sessions: go again (same format + role), or drill the weakest topics in practice mode. */
function NextSession({ report }: { report: InterviewReport }) {
  const weak = [
    ...new Set(
      [...report.topics]
        .filter((t) => t.accuracy < 60)
        .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts)
        .map((t) => practiceTopicForContent([t.topic], null))
        .filter((t): t is string => t != null),
    ),
  ].slice(0, 2);
  return (
    <CtaShell>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-title-sm font-semibold tracking-[-0.025em] text-fg">Ready for the next one?</h2>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href={sessionHref(report.mode, report.roleId)}>
              <RotateCcw />
              Go again
            </Link>
          </Button>
          {weak.length > 0 && (
            <Button asChild variant="secondary">
              <Link href={practiceHref({ roleId: report.roleId, difficulty: "adaptive", topics: weak })}>
                <Target />
                Practice {weak.map(topicLabel).join(" & ")}
              </Link>
            </Button>
          )}
          <Button asChild variant="ghost">
            <Link href="/dashboard">Back to dashboard</Link>
          </Button>
        </div>
      </div>
    </CtaShell>
  );
}
