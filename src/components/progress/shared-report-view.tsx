import * as React from "react";
import Link from "next/link";
import { Users, ArrowRight, CircleCheck, ClipboardList, CodeXml, FileUser, Lightbulb, Quote, Target, TrendingUp, type IconType } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Logo } from "@/components/ui/logo";
import { Eyebrow } from "@/components/ui/misc";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn } from "@/lib/utils";
import { formatMinutes, type SharedReportItem, type SharedReportView } from "@/lib/progress";
import { LANGUAGE_LABELS, type InterviewMode, type ItemKind, type Readiness } from "@/lib/types";

/**
 * Public, read-only "Shared report" page body. Everything it shows comes from SharedReportView, which the
 * server builds from a whitelist — this component never sees integrity details, contact info or resume data.
 */

const MODE: Record<InterviewMode, { label: string; icon: IconType }> = {
  oa: { label: "Online Assessment", icon: ClipboardList },
  technical: { label: "Technical Interview", icon: CodeXml },
  resume: { label: "Resume Deep-Dive", icon: FileUser },
  behavioral: { label: "Behavioral Interview", icon: Users },
  practice: { label: "Practice session", icon: Target },
};

const READINESS: Record<Readiness, { label: string; tone: "success" | "accent" | "warning" | "orange"; blurb: string }> = {
  ready: { label: "Interview-ready", tone: "success", blurb: "Performing at the level this role expects." },
  almost: { label: "Almost there", tone: "accent", blurb: "Close, with a few specific gaps to close." },
  developing: { label: "Developing", tone: "warning", blurb: "A solid foundation, with clear areas to build." },
  not_yet: { label: "Not yet", tone: "orange", blurb: "Building the fundamentals." },
};

const KIND: Record<ItemKind, string> = { coding: "Coding", mcq: "Multiple choice", conceptual: "Conceptual" };
const DIFFICULTY: Record<number, string> = { 1: "Warm-up", 2: "Easy", 3: "Medium", 4: "Hard", 5: "Expert" };

const ACRONYMS: Record<string, string> = { sql: "SQL", dp: "DP", os: "OS", oop: "OOP", dbms: "DBMS", ml: "ML", api: "API", "rest-api": "REST APIs" };
function prettyTopic(t: string): string {
  const key = t.trim().toLowerCase();
  if (ACRONYMS[key]) return ACRONYMS[key];
  const s = key.replace(/[-_]+/g, " ").split(/\s+/).map((w) => ACRONYMS[w] ?? w).join(" ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function tone(score: number): "success" | "accent" | "warning" | "danger" {
  if (score >= 80) return "success";
  if (score >= 60) return "accent";
  if (score >= 45) return "warning";
  return "danger";
}
const FILL = { success: "bg-success", accent: "bg-accent", warning: "bg-warning", danger: "bg-danger" } as const;
const TRACK = { success: "bg-success-soft", accent: "bg-accent-soft", warning: "bg-warning-soft", danger: "bg-danger-soft" } as const;

function Meter({ value, label }: { value: number; label: string }) {
  const t = tone(value);
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full", TRACK[t])}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
    >
      <div className={cn("h-full rounded-full", FILL[t])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

/** Static score ring (no animation on a page people open once). */
function Ring({ value, size = 148 }: { value: number; size?: number }) {
  const stroke = 11;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div role="img" aria-label={`Overall score ${v} out of 100`} className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <defs>
          <linearGradient id="shared-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="100%" stopColor="#a855f7" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent-soft)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#shared-ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
        <span className="text-display-lg leading-none font-semibold tracking-[-0.045em] text-fg">{v}</span>
        <span className="mt-1 text-micro font-medium tracking-[0.08em] text-fg-subtle uppercase">Overall</span>
      </span>
    </div>
  );
}

function SectionTitle({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) {
  return (
    <div className="mb-4 flex flex-col gap-1">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 id={id} className="text-title font-semibold tracking-[-0.03em] text-fg">
        {title}
      </h2>
    </div>
  );
}

function ItemRow({ item }: { item: SharedReportItem }) {
  const skipped = item.status === "skipped";
  const facts = [
    KIND[item.kind],
    DIFFICULTY[item.difficulty],
    item.timeSec ? formatMinutes(item.timeSec) : null,
    item.hintsUsed ? `${item.hintsUsed} hint${item.hintsUsed === 1 ? "" : "s"}` : null,
    item.solutionViewed ? "solution viewed" : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:px-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-micro font-semibold text-fg ring-1 ring-line">
          {item.seq}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-body font-medium text-fg">{item.title}</p>
          <p className="mt-0.5 text-caption text-fg-muted">{facts.join(" · ")}</p>
        </div>
        <span className="shrink-0 text-right">
          {skipped ? (
            <span className="text-small text-fg-subtle">Skipped</span>
          ) : (
            <span className="text-lead font-semibold tracking-[-0.02em] text-fg">
              {item.score}
              <span className="text-caption font-normal text-fg-subtle">/100</span>
            </span>
          )}
        </span>
      </div>
      <div className="pl-9">
        {!skipped && <Meter value={item.score} label={`${item.title} score`} />}
        <p className="mt-2 text-small text-fg-muted">{item.summary}</p>
        {item.code && (
          <details className="group mt-3 rounded-xl border border-line bg-surface-2/60">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-small font-medium text-fg [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-1.5">
                <CodeXml className="size-4 text-fg-muted" aria-hidden />
                Submitted code · {LANGUAGE_LABELS[item.code.language]}
              </span>
              <span className="text-caption text-fg-subtle group-open:hidden">Show</span>
              <span className="hidden text-caption text-fg-subtle group-open:inline">Hide</span>
            </summary>
            <pre className="max-h-[28rem] overflow-auto border-t border-line px-3 py-3 font-mono text-caption leading-relaxed text-fg">
              <code>{item.code.code}</code>
            </pre>
          </details>
        )}
      </div>
    </li>
  );
}

export function SharedReport({ view }: { view: SharedReportView }) {
  const mode = MODE[view.mode];
  const ModeIcon = mode.icon;
  const readiness = READINESS[view.readiness];
  const date = new Date(view.date).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const hasInsights = view.strengths.length + view.weaknesses.length > 0;

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" aria-label="ProctorMind home" className="rounded-lg">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <Badge tone="neutral">
              Shared report<span className="max-sm:hidden"> · read-only</span>
            </Badge>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-12 px-4 py-8 sm:px-6 sm:py-10">
        {/* hero */}
        <section className="relative overflow-hidden rounded-3xl border border-line bg-surface shadow-soft">
          <div
            className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.2] [mask-image:radial-gradient(70%_80%_at_100%_0%,black,transparent)] dark:opacity-[0.28]"
            aria-hidden
          >
            <div className="mesh" />
          </div>
          <div className="relative p-5 sm:p-8">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 text-small text-fg-muted">
              <Badge tone="accent">
                <ModeIcon weight="bold" />
                {mode.label}
              </Badge>
              <span>{view.roleLabel}</span>
              <span className="text-fg-subtle" aria-hidden>
                ·
              </span>
              <span>{date}</span>
              {view.durationSec > 0 && (
                <>
                  <span className="text-fg-subtle" aria-hidden>
                    ·
                  </span>
                  <span>{formatMinutes(view.durationSec)}</span>
                </>
              )}
            </div>
            <h1 className="mt-4 text-display-sm font-semibold tracking-[-0.04em] text-fg sm:text-display">
              {view.anonymous ? "Candidate report" : `${view.candidate}’s report`}
            </h1>

            <div className="mt-8 flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:gap-10">
              <Ring value={view.overall} />
              <div className="flex w-full flex-col items-center gap-5 text-center sm:items-start sm:text-left">
                <div>
                  <Badge tone={readiness.tone} className="px-3 py-1 text-small">
                    {view.readiness === "ready" ? <CircleCheck weight="fill" /> : <TrendingUp weight="bold" />}
                    {readiness.label}
                  </Badge>
                  <p className="mt-2 text-small text-fg-muted">{readiness.blurb}</p>
                </div>
                {view.understanding != null && (
                  <div className="w-full max-w-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-small font-medium text-fg">Understanding</span>
                      <span className="text-body-lg font-semibold text-fg">
                        {view.understanding}
                        <span className="text-caption font-normal text-fg-subtle">/100</span>
                      </span>
                    </div>
                    <p className="mt-0.5 text-caption text-fg-muted">Code, explanation and delivery, combined.</p>
                    <div className="mt-2">
                      <Meter value={view.understanding} label="Understanding score" />
                    </div>
                  </div>
                )}
                {view.practice && (
                  <p className="text-small text-fg-muted">
                    Solved <span className="font-semibold text-fg">{view.practice.solved}</span> of {view.practice.attempted} questions (
                    {view.practice.accuracy}% accuracy).
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        {view.dimensions.length > 0 && (
          <section aria-labelledby="scores-title">
            <SectionTitle id="scores-title" eyebrow="Breakdown" title="Scores" />
            <Card className="p-5 sm:p-6">
              <ul className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
                {view.dimensions.map((d) => (
                  <li key={d.key}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-body font-medium text-fg">{d.label}</span>
                      <span className="text-body-lg font-semibold text-fg tabular-nums">
                        {d.score}
                        <span className="text-caption font-normal text-fg-subtle">/100</span>
                      </span>
                    </div>
                    <div className="mt-2">
                      <Meter value={d.score} label={`${d.label} score`} />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}

        {hasInsights && (
          <section aria-labelledby="insights-title">
            <SectionTitle id="insights-title" eyebrow="Summary" title="Strengths and areas to improve" />
            <div className={cn("grid gap-4", view.strengths.length && view.weaknesses.length && "md:grid-cols-2")}>
              {[
                { key: "s", title: "Strengths", icon: CircleCheck, cls: "bg-success-soft text-success", items: view.strengths },
                { key: "w", title: "To improve", icon: Lightbulb, cls: "bg-warning-soft text-warning", items: view.weaknesses },
              ]
                .filter((c) => c.items.length > 0)
                .map((c) => {
                  const Icon = c.icon;
                  return (
                    <Card key={c.key} className="p-5 sm:p-6">
                      <div className="flex items-center gap-2.5">
                        <span className={cn("inline-flex size-8 items-center justify-center rounded-xl", c.cls)}>
                          <Icon className="size-[18px]" aria-hidden />
                        </span>
                        <h3 className="text-body-lg font-semibold tracking-[-0.01em] text-fg">{c.title}</h3>
                      </div>
                      <ul className="mt-4 flex flex-col gap-3">
                        {c.items.map((t, i) => (
                          <li key={i} className="flex gap-3 text-body leading-relaxed text-fg">
                            <span className="mt-[9px] size-1.5 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
                            {t}
                          </li>
                        ))}
                      </ul>
                    </Card>
                  );
                })}
            </div>
          </section>
        )}

        {view.items.length > 0 && (
          <section aria-labelledby="questions-title">
            <SectionTitle id="questions-title" eyebrow="Question by question" title="How each one went" />
            <Card className="overflow-hidden">
              <ul className="divide-y divide-line">
                {view.items.map((it) => (
                  <ItemRow key={it.seq} item={it} />
                ))}
              </ul>
            </Card>
            {view.topics.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {view.topics.map((t) => (
                  <Badge key={t.topic} tone="outline">
                    {prettyTopic(t.topic)} · {t.accuracy}%
                  </Badge>
                ))}
              </div>
            )}
          </section>
        )}

        {view.highlights.length > 0 && (
          <section aria-labelledby="moments-title">
            <SectionTitle id="moments-title" eyebrow="In their words" title="Moments that stood out" />
            <div className="grid gap-4 md:grid-cols-2">
              {view.highlights.map((h, i) => (
                <figure key={i} className="flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
                  <Quote weight="fill" className="size-5 text-accent/70" aria-hidden />
                  <blockquote className="mt-3 flex-1 text-body-lg leading-relaxed text-fg">&ldquo;{h.text}&rdquo;</blockquote>
                  <figcaption className="mt-4 border-t border-line pt-3 text-small text-fg-muted">
                    <span className="font-medium text-fg">{h.speaker === "candidate" ? view.candidate : "Interviewer"}</span>
                    <span className="text-fg-subtle"> · </span>
                    {h.note}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        <section className="relative overflow-hidden rounded-3xl border border-line bg-surface p-6 shadow-soft sm:p-8">
          <div
            className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.14] [mask-image:radial-gradient(60%_90%_at_0%_100%,black,transparent)] dark:opacity-20"
            aria-hidden
          >
            <div className="mesh" />
          </div>
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-title-sm font-semibold tracking-[-0.025em] text-fg">Practice with a live interviewer</h2>
              <p className="mt-1 text-small text-fg-muted">Voice-first mock interviews and assessments, with a report like this one.</p>
            </div>
            <Button asChild>
              <Link href="/">
                Try ProctorMind
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </section>

        <p className="text-center text-caption text-fg-subtle">
          This is a read-only copy shared by the candidate. Contact details, resume and session monitoring are never included.
        </p>
      </main>
    </div>
  );
}
