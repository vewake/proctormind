"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Books, Check, Eye, Lightbulb } from "@/components/icons";
import { LANGUAGE_LABELS, type RevealedSolution } from "@/lib/types";
import { Button, Markdown } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { useSession } from "./use-interview-session";
import { ConfirmSheet } from "./confirm-sheet";
import { CopyButton, SectionLabel } from "./item-common";

/**
 * Practice help for one item, kept current by the controller (reveal() updates currentItem.assist).
 * Reveals only work while the item is open: in practice, coding / explain items stay open after a submit
 * (re-submit, hints, solution) until the candidate moves on; an MCQ closes when answered.
 */
function useAssist(ctl: SessionController, itemId: string) {
  const assist = useSession(ctl, (s) => (s.currentItem?.id === itemId ? (s.currentItem.assist ?? null) : null));
  const open = useSession(
    ctl,
    (s) => s.currentItem?.id === itemId && (s.currentItem.status === "active" || s.currentItem.kind !== "mcq"),
  );
  const evaluated = useSession(ctl, (s) => s.currentItem?.id === itemId && (s.currentItem.evaluation != null || s.evaluation != null));
  const revealing = useSession(ctl, (s) => s.revealing);
  const locked = useSession(ctl, (s) => !s.begun || s.finish !== null || s.advancing);
  /** already solved: seeing the answer now doesn't cost anything, so the confirm says so */
  const solved = useSession(ctl, (s) => {
    if (s.currentItem?.id !== itemId) return false;
    const e = s.currentItem.evaluation ?? s.evaluation;
    if (!e) return false;
    if (e.kind === "coding") return e.correctness >= 1;
    return e.kind === "conceptual" ? e.score >= 0.7 : false;
  });
  return { assist, open, evaluated, revealing, locked, solved };
}

function HelpCard({ icon, title, detail, action, children }: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section aria-label="Help" className="rounded-2xl border border-line bg-surface shadow-soft">
      {/* in a narrow problem panel the actions wrap under the text instead of squeezing it into a column */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 p-3.5 pl-4">
        <div className="flex min-w-[13rem] flex-1 items-center gap-3">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-warning-soft text-warning-fg" aria-hidden>
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-small font-semibold tracking-[-0.005em]">{title}</p>
            <p className="text-caption text-pretty text-fg-muted">{detail}</p>
          </div>
        </div>
        {action && <div className="ml-auto flex shrink-0 items-center gap-1.5">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** Approach, complexity and the reference code (with copy). */
export function RevealedSolutionView({ solution, className }: { solution: RevealedSolution; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-surface-2 px-2.5 font-mono text-caption text-fg">
          <span className="font-sans text-fg-muted">Time</span> {solution.time}
        </span>
        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-surface-2 px-2.5 font-mono text-caption text-fg">
          <span className="font-sans text-fg-muted">Space</span> {solution.space}
        </span>
      </div>
      {solution.approach && <Markdown className="text-body text-fg">{solution.approach}</Markdown>}
      {solution.code && (
        <div className="overflow-hidden rounded-xl border border-line bg-surface-2/60">
          <div className="flex items-center justify-between border-b border-line py-1 pr-1.5 pl-3.5">
            <span className="text-micro font-medium tracking-[0.06em] text-fg-subtle uppercase">
              {LANGUAGE_LABELS[solution.language] ?? solution.language}
            </span>
            <CopyButton text={solution.code} label="Copy solution" />
          </div>
          <pre className="max-h-[440px] overflow-auto px-3.5 py-3 font-mono text-caption leading-relaxed whitespace-pre text-fg">
            <code>{solution.code}</code>
          </pre>
        </div>
      )}
    </div>
  );
}

const reveal = { initial: { opacity: 0, height: 0 }, animate: { opacity: 1, height: "auto" }, exit: { opacity: 0, height: 0 } };

function HintList({ hints }: { hints: string[] }) {
  return (
    <ol className="flex flex-col gap-2" aria-label="Hints">
      {hints.map((h, i) => (
        <li key={i} className="rounded-xl bg-surface-2/70 px-3.5 py-2.5">
          <SectionLabel>Hint {i + 1}</SectionLabel>
          <Markdown className="mt-1 text-small text-fg">{h}</Markdown>
        </li>
      ))}
    </ol>
  );
}

/**
 * Coding help in practice: hints one at a time; the full solution unlocks after a hint or a submit and sits
 * behind a small confirm — seeing it first means the question won't count as solved.
 */
export function CodingHelp({ ctl, itemId }: { ctl: SessionController; itemId: string }) {
  const { assist, open, evaluated, revealing, locked, solved } = useAssist(ctl, itemId);
  const [confirm, setConfirm] = React.useState(false);
  const hints = assist?.hints ?? [];
  const exhausted = assist?.hintsExhausted ?? false;
  const solution = assist?.solution ?? null;
  const canHint = open && !exhausted && !solution;
  const canSolution = open && !solution && (hints.length > 0 || evaluated);

  const title = solution
    ? "Solution"
    : hints.length === 0
      ? "Stuck?"
      : exhausted
        ? "That's every hint"
        : `${hints.length} hint${hints.length === 1 ? "" : "s"} so far`;
  const detail = solution
    ? "Compare it with your approach."
    : canSolution
      ? exhausted
        ? "The full solution is next."
        : "Take another hint, or see the full solution."
      : "Get a nudge, one hint at a time. The solution unlocks after a hint or a submit.";

  if (!open && !solution && hints.length === 0) return null;
  return (
    <HelpCard
      icon={<Lightbulb weight="fill" className="size-4" />}
      title={title}
      detail={detail}
      action={
        <>
          {canHint && (
            <Button size="sm" variant="secondary" onClick={() => void ctl.reveal("hint")} loading={revealing} disabled={locked}>
              {hints.length ? "Next hint" : "Get a hint"}
            </Button>
          )}
          {canSolution && (
            <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} disabled={locked || revealing}>
              <Eye />
              Solution
            </Button>
          )}
        </>
      }
    >
      <AnimatePresence initial={false}>
        {(hints.length > 0 || solution) && (
          <motion.div key="body" {...reveal} transition={{ duration: 0.25 }} className="overflow-hidden">
            <div className="flex flex-col gap-3 border-t border-line px-4 pt-3.5 pb-4">
              {hints.length > 0 && <HintList hints={hints} />}
              {solution && <RevealedSolutionView solution={solution} />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <ConfirmSheet
        open={confirm}
        onOpenChange={setConfirm}
        title="Show the full solution?"
        description={
          solved
            ? "You've already solved it — compare your approach with a reference solution."
            : "You'll see a full solution — this question won't count as solved."
        }
        cancelLabel={solved ? "Not now" : "Keep trying"}
        confirmLabel="Show solution"
        confirmIcon={<Eye />}
        onConfirm={() => void ctl.reveal("solution")}
      />
    </HelpCard>
  );
}

/** Explain-out-loud help in practice: one key point at a time as a hint, or all of them (the model answer). */
export function ConceptualHelp({ ctl, itemId }: { ctl: SessionController; itemId: string }) {
  const { assist, open, evaluated, revealing, locked } = useAssist(ctl, itemId);
  const [confirm, setConfirm] = React.useState(false);
  const hints = assist?.hints ?? [];
  const exhausted = assist?.hintsExhausted ?? false;
  const points = assist?.keyPoints ?? null;

  const show = () => {
    if (evaluated) void ctl.reveal("solution");
    else setConfirm(true);
  };

  if (!open && !points && hints.length === 0) return null;
  return (
    <HelpCard
      icon={<Books weight="fill" className="size-4" />}
      title={points ? "Key points" : hints.length ? `${hints.length} hint${hints.length === 1 ? "" : "s"} so far` : "Want a nudge?"}
      detail={points ? "What a strong answer covers." : "Take a hint, or see what a strong answer covers."}
      action={
        open && !points ? (
          <>
            {!exhausted && (
              <Button size="sm" variant="secondary" onClick={() => void ctl.reveal("hint")} loading={revealing} disabled={locked}>
                {hints.length ? "Next hint" : "Get a hint"}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={show} disabled={locked || revealing}>
              <Eye />
              Key points
            </Button>
          </>
        ) : undefined
      }
    >
      <AnimatePresence initial={false}>
        {(points?.length || hints.length > 0) && (
          <motion.div key="points" {...reveal} transition={{ duration: 0.25 }} className="overflow-hidden">
            <div className="flex flex-col gap-3 border-t border-line px-4 pt-3.5 pb-4">
              {points && points.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {points.map((p, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-body text-fg">
                      <Check weight="bold" className="mt-1 size-3.5 shrink-0 text-success-fg" aria-hidden />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <HintList hints={hints} />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <ConfirmSheet
        open={confirm}
        onOpenChange={setConfirm}
        title="Show the key points?"
        description="You'll see what a strong answer covers — this question won't count as solved."
        cancelLabel="Keep trying"
        confirmLabel="Show key points"
        confirmIcon={<Eye />}
        onConfirm={() => void ctl.reveal("solution")}
      />
    </HelpCard>
  );
}

/** Multiple choice in practice: one nudge that rules out a wrong option, before answering. */
export function McqHelp({ ctl, itemId }: { ctl: SessionController; itemId: string }) {
  const { assist, open, revealing, locked } = useAssist(ctl, itemId);
  const hints = assist?.hints ?? [];
  const exhausted = assist?.hintsExhausted ?? false;
  if (!open && hints.length === 0) return null;
  if (hints.length === 0) {
    if (exhausted) return null;
    return (
      <div className="flex items-center justify-center gap-2 text-small text-fg-muted">
        <Lightbulb className="size-4 text-warning-fg" aria-hidden />
        <span>Unsure?</span>
        <Button variant="link" size="sm" onClick={() => void ctl.reveal("hint")} disabled={locked || revealing} className="h-auto text-small">
          Rule one option out
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-warning-soft/60 px-3.5 py-2.5 text-small text-fg">
      <Lightbulb weight="fill" className="mt-0.5 size-4 shrink-0 text-warning-fg" aria-hidden />
      <Markdown className="text-small text-fg [&_p]:m-0">{hints[hints.length - 1]}</Markdown>
    </div>
  );
}
