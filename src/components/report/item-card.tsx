"use client";
import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  FileCode,
  Lightbulb,
  MessageSquareText,
  Minus,
  Timer,
  TriangleAlert,
  X,
  type IconType,
} from "@/components/icons";
import { INTERVIEWER_NAME, KIND_META } from "@/components/interview/meta";
import { Markdown } from "@/components/ui/markdown";
import { cn } from "@/lib/utils";
import {
  LANGUAGE_LABELS,
  type CodingEvaluation,
  type ConceptualEvaluation,
  type Language,
  type McqEvaluation,
  type ReportItem,
  type TestResult,
} from "@/lib/types";
import { DIFFICULTY_LABEL, TONE_CLASSES, complexityMatches, scoreTone, type ScoreTone } from "./format";
import { HelpChips, Pill } from "./sections";
import type { ReportItemExtras } from "./types";
import { SaveQuestionButton, SavedNote } from "@/components/saved";

/** Practice result wording — no pass/fail, just where each question landed. */
function practiceResult(item: ReportItem, notReached: boolean): { label: string; tone: ScoreTone; icon?: IconType } {
  if (notReached) return { label: "Not counted", tone: "neutral" };
  if (!item.evaluation) return { label: "Skipped", tone: "neutral" };
  if (item.score >= 70) return { label: "Solved", tone: "success", icon: CircleCheck };
  // the score is capped once the solution / model answer was seen first — not a miss, just not solo
  if (item.assist?.solution || item.assist?.keyPoints) return { label: "With solution", tone: "neutral" };
  if (item.score >= 40) return { label: `Partly · ${item.score}`, tone: "warning" };
  return { label: "Not yet", tone: "danger" };
}

/** Collapsed: title, result and a one-line summary. Expanded: only what helps the candidate improve. */
export function ItemCard({
  item,
  extras,
  practice = false,
  interviewId,
  savable = false,
}: {
  item: ReportItem;
  extras?: ReportItemExtras;
  practice?: boolean;
  interviewId?: string;
  /** bookmark + personal note (owner's report only) */
  savable?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const panelId = React.useId();
  const Icon = KIND_META[item.kind]?.icon ?? FileCode;
  const notReached = item.summary.startsWith("Not reached") || item.summary.startsWith("Still open");
  const tone = notReached ? "neutral" : scoreTone(item.score);
  const result = practice ? practiceResult(item, notReached) : null;
  const hints = item.assist?.hints.length ?? 0;
  const solution = Boolean(item.assist?.solution || item.assist?.keyPoints);
  const learn = !notReached && (item.score < 70 || item.status === "skipped");
  const canSave = savable && !!interviewId && item.status !== "active";

  return (
    <div
      id={`item-${item.itemId}`}
      className={cn(
        "pm-print-avoid scroll-mt-24 rounded-2xl border border-line bg-surface shadow-soft transition-shadow duration-200",
        open ? "shadow-lift" : "hover:shadow-lift",
      )}
    >
      <div className="relative">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full cursor-pointer items-start gap-3.5 rounded-2xl p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:gap-4 sm:p-5"
        >
          {/* phones: the kind icon gives its width to the title (the result pill already sits on the right) */}
          <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted ring-1 ring-line sm:inline-flex">
            <Icon className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="shrink-0 text-caption font-medium text-fg-subtle tabular-nums">Q{item.seq}</span>
              <span className="min-w-0 text-body-lg font-semibold tracking-[-0.01em] text-fg">{item.title}</span>
            </span>
            <span className="mt-0.5 line-clamp-2 block text-small text-fg-muted">{item.summary}</span>
            <span className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              {extras?.topic && <Pill tone="neutral">{extras.topic}</Pill>}
              <span className="text-caption text-fg-muted">
                {DIFFICULTY_LABEL[item.difficulty] ?? `Level ${item.difficulty}`}
              </span>
              <HelpChips hints={hints} solution={solution} timeSec={item.timeSec} />
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2.5 self-center sm:gap-4">
            {result ? (
              <Pill tone={result.tone} className="px-2.5 py-1">
                {result.icon && <result.icon weight="fill" aria-hidden />}
                {result.label}
              </Pill>
            ) : (
              <span className="flex flex-col items-end gap-1.5">
                <span className="flex items-baseline gap-0.5">
                  <span
                    className={cn(
                      "text-title font-semibold tracking-[-0.03em] tabular-nums",
                      notReached ? "text-fg-subtle" : "text-fg",
                    )}
                  >
                    {notReached ? "—" : item.score}
                  </span>
                  {!notReached && <span className="text-micro text-fg-subtle">/100</span>}
                  <span className="sr-only">{notReached ? "not scored" : "out of 100"}</span>
                </span>
                <span
                  className={cn("hidden h-1 w-14 overflow-hidden rounded-full sm:block", TONE_CLASSES[tone].track)}
                  aria-hidden
                >
                  <span
                    className={cn("block h-full rounded-full", TONE_CLASSES[tone].fill)}
                    style={{ width: `${notReached ? 0 : item.score}%` }}
                  />
                </span>
              </span>
            )}
            <ChevronDown
              className={cn(
                "size-4 text-fg-subtle transition-transform duration-300 print:hidden",
                open && "rotate-180",
              )}
              aria-hidden
            />
          </span>
        </button>

        {(learn || canSave) && (
          <div data-print-hide className="-mt-2 flex items-center justify-end gap-3 px-4 pb-3 sm:px-5">
            {canSave && <SaveQuestionButton itemId={item.itemId} interviewId={interviewId!} />}
            {learn && (
              <Link
                href={`/review/${encodeURIComponent(item.itemId)}`}
                className="group inline-flex items-center gap-1 rounded-md text-small font-medium text-accent transition-colors hover:text-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Learn from this
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            )}
          </div>
        )}
      </div>

      <div id={panelId} className="pm-collapse" data-open={open} inert={!open}>
        <div>
          <div className="flex flex-col gap-4 border-t border-line px-4 pt-4 pb-5 sm:px-5">
            {canSave && <SavedNote itemId={item.itemId} />}
            {item.evaluation?.kind === "coding" && <CodingDetails item={item} ev={item.evaluation} extras={extras} />}
            {item.kind === "mcq" && (
              <McqDetails ev={item.evaluation?.kind === "mcq" ? item.evaluation : null} extras={extras} />
            )}
            {item.kind === "conceptual" && (
              <ConceptualDetails ev={item.evaluation?.kind === "conceptual" ? item.evaluation : null} extras={extras} />
            )}
            {item.kind === "coding" && !item.evaluation && (
              <p className="text-body text-fg-muted">
                {notReached
                  ? practice
                    ? "This one was still open when you finished, so it isn't counted."
                    : "The session ended while this problem was on screen, so it isn't counted in your scores."
                  : practice
                    ? "You moved on without submitting — it's worth another try."
                    : "No solution was submitted for this problem, so it counts as zero."}
              </p>
            )}
            <Conversation extras={extras} />
            {item.assist && <AssistDetails assist={item.assist} />}
            {extras?.code && (
              <Disclosure
                icon={FileCode}
                label={extras.code.isDraft ? "Your last draft" : "Your code"}
                meta={LANGUAGE_LABELS[extras.code.language as Language] ?? extras.code.language}
              >
                <pre className="max-h-96 overflow-auto border-t border-line px-4 py-3 font-mono text-caption leading-relaxed text-fg">
                  <code>{extras.code.code}</code>
                </pre>
              </Disclosure>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** "You said …" + the interviewer's follow-up, from the transcript. */
function Conversation({ extras }: { extras?: ReportItemExtras }) {
  if (!extras?.explanation) return null;
  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-surface-2/60 p-4 ring-1 ring-line">
      <figure>
        <figcaption className="text-caption font-medium text-fg-muted">Your explanation</figcaption>
        <blockquote className="mt-1 text-body text-pretty text-fg">&ldquo;{extras.explanation}&rdquo;</blockquote>
      </figure>
      {extras.followUp && (
        <figure className="border-t border-line pt-2.5">
          <figcaption className="text-caption font-medium text-fg-muted">{INTERVIEWER_NAME} followed up</figcaption>
          <blockquote className="mt-1 text-body text-pretty text-fg-muted">&ldquo;{extras.followUp}&rdquo;</blockquote>
        </figure>
      )}
    </div>
  );
}

/** Practice help used on the question: the hints in order, and the solution / model answer if revealed. */
function AssistDetails({ assist }: { assist: NonNullable<ReportItem["assist"]> }) {
  if (assist.hints.length === 0 && !assist.solution && !assist.keyPoints) return null;
  return (
    <div className="flex flex-col gap-3">
      {assist.hints.length > 0 && (
        <section className="rounded-xl bg-warning-soft/60 p-4">
          <h4 className="flex items-center gap-1.5 text-small font-semibold text-fg">
            <Lightbulb weight="bold" className="size-4 text-warning-fg" aria-hidden />
            Hints you used
          </h4>
          <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-small text-fg marker:text-fg-muted">
            {assist.hints.map((h, i) => (
              <li key={i} className="text-pretty">
                {h}
              </li>
            ))}
          </ol>
        </section>
      )}
      {assist.solution && (
        <Disclosure
          icon={FileCode}
          label="Solution"
          meta={`${assist.solution.time} time · ${assist.solution.space} space`}
        >
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
            {assist.solution.approach && <Markdown className="text-body">{assist.solution.approach}</Markdown>}
            {assist.solution.code && (
              <pre className="max-h-96 overflow-auto rounded-lg bg-surface px-3 py-2.5 font-mono text-caption leading-relaxed text-fg ring-1 ring-line">
                <code>{assist.solution.code}</code>
              </pre>
            )}
          </div>
        </Disclosure>
      )}
      {assist.keyPoints && assist.keyPoints.length > 0 && (
        <Disclosure icon={MessageSquareText} label="Model answer">
          <ul className="flex flex-col gap-1.5 border-t border-line px-4 py-3">
            {assist.keyPoints.map((p) => (
              <li key={p} className="flex gap-2 text-small text-fg">
                <Check weight="bold" className="mt-0.5 size-3.5 shrink-0 text-success-fg" aria-hidden />
                {p}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}

/** A quiet native <details> row, collapsed by default. */
function Disclosure({
  icon: Icon,
  label,
  meta,
  children,
}: {
  icon: IconType;
  label: string;
  meta?: string;
  children: React.ReactNode;
}) {
  return (
    <details className="group rounded-xl border border-line bg-surface-2/60">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-4 py-3 text-small font-medium text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
        {label}
        {meta && <span className="min-w-0 truncate font-normal text-fg-muted">· {meta}</span>}
        <ChevronDown
          className="ml-auto size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      {children}
    </details>
  );
}

function Fact({ tone, children }: { tone: "success" | "warning" | "neutral"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-small text-fg ring-1",
        tone === "success" && "bg-success-soft ring-transparent",
        tone === "warning" && "bg-warning-soft ring-transparent",
        tone === "neutral" && "bg-surface ring-line",
      )}
    >
      {children}
    </span>
  );
}

const TEST_META: Record<TestResult["status"], { icon: IconType; cls: string; label: string }> = {
  passed: { icon: CircleCheck, cls: "text-success-fg", label: "Passed" },
  failed: { icon: CircleX, cls: "text-danger-fg", label: "Wrong answer" },
  error: {
    icon: TriangleAlert,
    cls: "text-warning-fg",
    label: "Runtime error",
  },
  timeout: { icon: Timer, cls: "text-warning-fg", label: "Timed out" },
};

function CodingDetails({ item, ev, extras }: { item: ReportItem; ev: CodingEvaluation; extras?: ReportItemExtras }) {
  const failing = ev.run.tests.filter((t) => !t.hidden && t.status !== "passed");
  const allPassed = ev.run.total > 0 && ev.run.passed === ev.run.total;
  // complexity of code that passed nothing isn't meaningful — show only the target then
  const measured = ev.run.passed > 0 ? item.measuredComplexity : null;
  const optimal = item.optimalComplexity;
  const matched = complexityMatches(measured, optimal);
  const claimed = extras?.claimedComplexity ?? null;
  const claimMismatch = !!claimed && !!measured && !complexityMatches(claimed, measured);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Fact tone={allPassed ? "success" : "warning"}>
          {allPassed ? (
            <CircleCheck weight="fill" className="size-4 text-success-fg" aria-hidden />
          ) : (
            <CircleX weight="fill" className="size-4 text-warning-fg" aria-hidden />
          )}
          <span className="tabular-nums">
            {ev.run.passed}/{ev.run.total}
          </span>{" "}
          tests passed
        </Fact>
        {(measured || optimal) && (
          <Fact tone={matched ? "success" : measured ? "warning" : "neutral"}>
            {measured && (
              <>
                <span className="text-fg-muted">Your solution</span>
                <span className="font-mono text-caption font-semibold">{measured}</span>
                <span className="text-fg-subtle" aria-hidden>
                  ·
                </span>
              </>
            )}
            <span className="text-fg-muted">{measured ? "Optimal" : "Target"}</span>
            <span className="font-mono text-caption font-semibold">{optimal ?? "—"}</span>
          </Fact>
        )}
      </div>

      {claimMismatch && (
        <p className="text-small text-fg-muted">
          You described it as <span className="font-mono text-fg">{claimed}</span>, but it ran like{" "}
          <span className="font-mono text-fg">{measured}</span>.
        </p>
      )}

      {ev.run.status === "compile_error" && ev.run.compileOutput && (
        <pre className="max-h-40 overflow-auto rounded-lg bg-danger-soft px-3 py-2 font-mono text-caption text-danger-fg">
          {ev.run.compileOutput}
        </pre>
      )}

      {failing.length > 0 && (
        <ul className="flex flex-col gap-2">
          {failing.map((t) => {
            const meta = TEST_META[t.status];
            const TIcon = meta.icon;
            return (
              <li key={t.index} className="rounded-xl bg-surface-2/60 px-3.5 py-3 ring-1 ring-line">
                <div className="flex items-center gap-2 text-small">
                  <TIcon weight="fill" className={cn("size-4", meta.cls)} aria-hidden />
                  <span className="font-medium text-fg">Sample {t.index + 1}</span>
                  <span className="text-fg-muted">· {meta.label}</span>
                </div>
                {(t.input != null || t.expected != null) && (
                  <dl className="mt-2.5 grid gap-2 text-caption sm:grid-cols-3">
                    {[
                      ["Input", t.input],
                      ["Expected", t.expected],
                      ["Your output", t.actual ?? t.stderr],
                    ].map(([label, value]) => (
                      <div key={label} className="min-w-0">
                        <dt className="mb-1 text-fg-muted">{label}</dt>
                        <dd>
                          <pre className="max-h-24 overflow-auto rounded-md bg-surface px-2 py-1.5 font-mono text-micro text-fg ring-1 ring-line">
                            {value?.trim() || "—"}
                          </pre>
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function McqDetails({ ev, extras }: { ev: McqEvaluation | null; extras?: ReportItemExtras }) {
  const options = extras?.options ?? [];
  const answerIndex = ev?.answerIndex ?? extras?.answer?.index ?? -1;
  const choice = ev?.choiceIndex ?? -1;
  const explanation = ev?.explanation ?? extras?.answer?.explanation ?? "";
  return (
    <div className="flex flex-col gap-3">
      {extras?.prompt && <Markdown className="text-body">{extras.prompt}</Markdown>}
      {options.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {options.map((opt, i) => {
            const isAnswer = i === answerIndex;
            const isChoice = i === choice;
            return (
              <li
                key={i}
                className={cn(
                  "flex items-start gap-3 rounded-xl px-3 py-2.5 text-body ring-1",
                  isAnswer
                    ? "bg-success-soft ring-transparent"
                    : isChoice
                      ? "bg-danger-soft ring-transparent"
                      : "bg-surface ring-line",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-caption font-semibold",
                    isAnswer
                      ? "bg-success text-white"
                      : isChoice
                        ? "bg-danger text-white"
                        : "bg-surface-2 text-fg-muted",
                  )}
                >
                  {isAnswer ? (
                    <Check weight="bold" className="size-3.5" aria-hidden />
                  ) : isChoice ? (
                    <X weight="bold" className="size-3.5" aria-hidden />
                  ) : (
                    String.fromCharCode(65 + i)
                  )}
                </span>
                <span className="min-w-0 flex-1 pt-0.5 text-fg">{opt}</span>
                {(isAnswer || isChoice) && (
                  <span className="shrink-0 pt-0.5 text-caption font-medium text-fg-muted">
                    {isAnswer && isChoice ? "Your answer · correct" : isAnswer ? "Correct answer" : "Your answer"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!ev && <p className="text-small text-fg-muted">You didn&apos;t answer this one.</p>}
      {explanation && (
        <div className="rounded-xl bg-surface-2/70 px-4 py-3 text-small text-pretty text-fg-muted">
          <span className="font-medium text-fg">Why: </span>
          {explanation}
        </div>
      )}
    </div>
  );
}

function PointList({
  title,
  points,
  empty,
  kind,
}: {
  title: string;
  points: string[];
  empty: string;
  kind: "covered" | "missed";
}) {
  return (
    <section className="rounded-xl bg-surface-2/60 p-4 ring-1 ring-line">
      <h4 className="mb-2.5 text-small font-semibold tracking-[-0.01em] text-fg">{title}</h4>
      {points.length ? (
        <ul className="flex flex-col gap-1.5">
          {points.map((p) => (
            <li key={p} className="flex gap-2 text-small text-fg">
              {kind === "covered" ? (
                <Check weight="bold" className="mt-0.5 size-3.5 shrink-0 text-success-fg" aria-hidden />
              ) : (
                <Minus weight="bold" className="mt-0.5 size-3.5 shrink-0 text-danger-fg" aria-hidden />
              )}
              {p}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-small text-fg-muted">{empty}</p>
      )}
    </section>
  );
}

function ConceptualDetails({ ev, extras }: { ev: ConceptualEvaluation | null; extras?: ReportItemExtras }) {
  return (
    <div className="flex flex-col gap-4">
      {extras?.prompt && <Markdown className="text-body">{extras.prompt}</Markdown>}
      {ev ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <PointList
              title="Covered"
              kind="covered"
              points={ev.coveredPoints}
              empty="None of the key points came through."
            />
            <PointList title="Missed" kind="missed" points={ev.missedPoints} empty="You covered every key point." />
          </div>
          {ev.feedback && <p className="text-body text-pretty text-fg-muted">{ev.feedback}</p>}
        </>
      ) : (
        <p className="text-small text-fg-muted">No answer was recorded for this question.</p>
      )}
      {extras?.answerText && (
        <Disclosure icon={MessageSquareText} label="Your written answer">
          <p className="border-t border-line px-4 py-3 text-body whitespace-pre-wrap text-fg">{extras.answerText}</p>
        </Disclosure>
      )}
    </div>
  );
}
