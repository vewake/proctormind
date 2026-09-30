"use client";
import * as React from "react";
import { Check, ChevronDown, CircleDashed, Lightbulb, Sparkles, TrendingUp } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SysDesignFeedback } from "@/lib/diagram";
import { cn, formatRelative } from "@/lib/utils";

/** Score → colour band (text uses the AA *-fg variants, bars the fill colours). */
function band(score: number): { text: string; bar: string; label: string } {
  if (score >= 0.75) return { text: "text-success-fg", bar: "bg-success", label: "Strong" };
  if (score >= 0.5) return { text: "text-accent", bar: "bg-accent", label: "Solid" };
  if (score >= 0.25) return { text: "text-warning-fg", bar: "bg-warning", label: "Thin" };
  return { text: "text-danger-fg", bar: "bg-danger", label: "Missing" };
}

export function SysDesignFeedbackPanel({
  feedback,
  onUseQuestion,
}: {
  feedback: SysDesignFeedback;
  /** "Answer it in your notes" */
  onUseQuestion: (q: string) => void;
}) {
  const overall = Math.round(feedback.overall * 100);
  const b = band(feedback.overall);
  return (
    <section aria-labelledby="sd-feedback-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-5 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:flex-row sm:items-center sm:p-6">
        <div className="flex items-baseline gap-2">
          <span className={cn("text-display font-semibold tracking-[-0.04em] tabular-nums", b.text)}>{overall}</span>
          <span className="text-body text-fg-subtle">/ 100</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="sd-feedback-title" className="text-title-sm font-semibold tracking-[-0.02em] text-fg">
              Feedback
            </h2>
            <Badge tone={feedback.method === "review" ? "accent" : "neutral"}>
              {feedback.method === "review" ? "Full review" : "Quick check"}
            </Badge>
          </div>
          <p className="mt-1 text-small text-fg-muted">
            {feedback.method === "review"
              ? feedback.usedImage
                ? "Mira looked at your drawing and read your notes."
                : "Mira read your board and your notes."
              : "Compared your notes and board labels with the key points. A full written review isn't available right now."}{" "}
            <span className="text-fg-subtle">
              {feedback.diagram.components} components · {feedback.diagram.connections} connections · {formatRelative(feedback.createdAt)}
            </span>
          </p>
        </div>
      </div>

      <ol className="flex flex-col gap-2">
        {feedback.stages.map((s) => (
          <StageRow key={s.id} stage={s} />
        ))}
      </ol>

      {(feedback.strengths.length > 0 || feedback.improvements.length > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {feedback.strengths.length > 0 && (
            <ListCard title="What worked" icon={<TrendingUp className="size-4 text-success-fg" aria-hidden />} items={feedback.strengths} />
          )}
          {feedback.improvements.length > 0 && (
            <ListCard title="Do next" icon={<Lightbulb className="size-4 text-warning-fg" aria-hidden />} items={feedback.improvements} />
          )}
        </div>
      )}

      <div className="relative overflow-hidden rounded-2xl border border-accent/25 bg-accent-soft p-5">
        <p className="flex items-center gap-2 text-caption font-semibold tracking-[0.06em] text-accent uppercase">
          <Sparkles className="size-3.5" aria-hidden />
          Mira’s next question
        </p>
        <p className="mt-2 text-lead text-pretty text-fg">{feedback.nextQuestion}</p>
        <Button size="sm" variant="secondary" className="mt-4" onClick={() => onUseQuestion(feedback.nextQuestion)}>
          Answer it in your notes
        </Button>
      </div>
    </section>
  );
}

function StageRow({ stage }: { stage: SysDesignFeedback["stages"][number] }) {
  const [open, setOpen] = React.useState(false);
  const b = band(stage.score);
  const pct = Math.round(stage.score * 100);
  const id = `sd-stage-${stage.id}`;
  return (
    <li className="rounded-2xl border border-line bg-surface">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-start gap-4 rounded-2xl p-4 text-left transition-colors hover:bg-surface-2/60 sm:items-center"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <span className="text-body font-semibold text-fg">{stage.label}</span>
            <span className={cn("text-caption font-medium", b.text)}>{b.label}</span>
          </div>
          <p className="mt-0.5 text-small text-pretty text-fg-muted">{stage.note}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3 pt-0.5 sm:pt-0">
          <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-surface-3 sm:block" aria-hidden>
            <div className={cn("h-full rounded-full", b.bar)} style={{ width: `${pct}%` }} />
          </div>
          <span className="w-9 text-right text-small font-medium text-fg tabular-nums">{pct}</span>
          <ChevronDown className={cn("size-4 text-fg-subtle transition-transform", open && "rotate-180")} aria-hidden />
        </div>
      </button>
      {open && (
        <div id={id} className="grid gap-4 border-t border-line px-4 py-4 sm:grid-cols-2">
          <PointList title="You covered" items={stage.covered} empty="Nothing from the key points yet." done />
          <PointList title="Worth adding" items={stage.missed} empty="You hit every key point here." />
        </div>
      )}
    </li>
  );
}

function PointList({ title, items, empty, done }: { title: string; items: string[]; empty: string; done?: boolean }) {
  return (
    <div>
      <p className="text-caption font-semibold tracking-[0.04em] text-fg-subtle uppercase">{title}</p>
      {items.length === 0 ? (
        <p className="mt-2 text-small text-fg-subtle">{empty}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1.5">
          {items.map((t) => (
            <li key={t} className="flex gap-2 text-small text-fg">
              {done ? (
                <Check className="mt-0.5 size-4 shrink-0 text-success-fg" aria-hidden />
              ) : (
                <CircleDashed className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
              )}
              <span className="text-pretty">{t}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ListCard({ title, icon, items }: { title: string; icon: React.ReactNode; items: string[] }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-5">
      <p className="flex items-center gap-2 text-body font-semibold text-fg">
        {icon}
        {title}
      </p>
      <ul className="mt-3 flex flex-col gap-2">
        {items.map((t) => (
          <li key={t} className="flex gap-2.5 text-small text-pretty text-fg-muted">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
