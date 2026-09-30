import * as React from "react";
import { cn } from "@/lib/utils";

/** Shared bits for the coaching pages (drills, resume coach, replay). Server- and client-safe. */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && <div className="mb-3">{back}</div>}
        {eyebrow && <p className="text-caption font-semibold tracking-[0.08em] text-accent uppercase">{eyebrow}</p>}
        <h1 className="mt-1.5 text-display-sm font-semibold tracking-[-0.035em] text-balance text-fg sm:text-display">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-body-lg text-pretty text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionTitle({ children, aside, id }: { children: React.ReactNode; aside?: React.ReactNode; id?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-body-lg font-semibold tracking-[-0.015em] text-fg">
        {children}
      </h2>
      {aside && <div className="text-small text-fg-subtle">{aside}</div>}
    </div>
  );
}

export type Tone = "good" | "ok" | "warn" | "neutral";

/** 0..100 → tone band (≥80 good, ≥60 ok, else warn). */
export function scoreTone(score: number | null | undefined): Tone {
  if (score == null) return "neutral";
  return score >= 80 ? "good" : score >= 60 ? "ok" : "warn";
}

const toneText: Record<Tone, string> = {
  good: "text-success-fg",
  ok: "text-accent",
  warn: "text-warning-fg",
  neutral: "text-fg-muted",
};
const toneBar: Record<Tone, string> = {
  good: "bg-success",
  ok: "bg-accent",
  warn: "bg-warning",
  neutral: "bg-fg-subtle",
};

/** Labelled 0..100 score with a thin bar. */
export function ScoreBar({ label, score, hint, className }: { label: string; score: number; hint?: string; className?: string }) {
  const tone = scoreTone(score);
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-small font-medium text-fg-muted">{label}</span>
        <span className={cn("text-title-sm font-semibold tabular-nums tracking-[-0.02em]", toneText[tone])}>
          {score}
          <span className="text-caption font-medium text-fg-subtle">/100</span>
        </span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={score}
      >
        <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", toneBar[tone])} style={{ width: `${score}%` }} />
      </div>
      {hint && <p className="text-caption text-fg-subtle">{hint}</p>}
    </div>
  );
}

/** Small stat: value + label (+ optional note). */
export function Stat({
  label,
  value,
  note,
  tone = "neutral",
  className,
}: {
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <span className="text-caption font-medium text-fg-subtle">{label}</span>
      <span className={cn("text-title-sm font-semibold tabular-nums tracking-[-0.02em]", tone === "neutral" ? "text-fg" : toneText[tone])}>
        {value}
      </span>
      {note && <span className="text-caption text-fg-subtle">{note}</span>}
    </div>
  );
}

/** Rounded icon tile used in empty states and list rows. */
export function IconTile({ children, tone = "accent", className }: { children: React.ReactNode; tone?: "accent" | "success" | "warning" | "neutral"; className?: string }) {
  const tones = {
    accent: "bg-accent-soft text-accent",
    success: "bg-success-soft text-success-fg",
    warning: "bg-warning-soft text-warning-fg",
    neutral: "bg-surface-2 text-fg-muted",
  } as const;
  return (
    <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5", tones[tone], className)}>
      {children}
    </span>
  );
}
