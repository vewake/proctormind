"use client";
import * as React from "react";
import { motion } from "motion/react";
import { Check, Lock, X } from "@/components/icons";
import type { InterviewItemView, PublicMcqContent } from "@/lib/types";
import { Button, Markdown } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { useSession } from "./use-interview-session";
import { isTypingTarget } from "./hooks";
import { isPracticeSession, NextButton, QuestionHeader, SkipQuestionButton } from "./item-common";
import { LETTERS } from "./meta";
import { McqHelp } from "./assist";

export function McqView({
  ctl,
  item,
  content,
}: {
  ctl: SessionController;
  item: InterviewItemView;
  content: PublicMcqContent;
}) {
  const submitting = useSession(ctl, (s) => s.submitting);
  const begun = useSession(ctl, (s) => s.begun);
  const evaluation = useSession(ctl, (s) => (s.evaluation?.kind === "mcq" ? s.evaluation : null));
  const [choice, setChoice] = React.useState<number | null>(() =>
    item.draft?.kind === "mcq" ? item.draft.choiceIndex : null,
  );
  const practice = isPracticeSession(ctl);
  const revealed = Boolean(evaluation);
  /** practice shows right / wrong + the explanation; a mock interview just locks the answer in */
  const graded = revealed && practice;
  const selected = evaluation ? evaluation.choiceIndex : choice;
  const optionRefs = React.useRef<(HTMLButtonElement | null)[]>([]);
  /** practice "Rule one option out": the hint reads "It's not C (…)" — fade that option */
  const ruledOut = useSession(ctl, (s) => {
    const hints = s.currentItem?.id === item.id ? (s.currentItem.assist?.hints ?? []) : [];
    for (const h of hints) {
      const m = /^It['’]s not ([A-F])\b/.exec(h.trim());
      if (m) return (LETTERS as readonly string[]).indexOf(m[1]);
    }
    return -1;
  });

  // the verdict + explanation land below the options: bring them into view once
  const resultRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!revealed) return;
    const t = window.setTimeout(() => resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 120);
    return () => window.clearTimeout(t);
  }, [revealed]);

  const choose = (i: number) => {
    if (revealed) return;
    setChoice(i);
    ctl.noteActivity();
    ctl.saveDraft(item.id, { kind: "mcq", choiceIndex: i });
  };

  const submit = () => {
    if (revealed || choice === null || submitting || !begun) return;
    void ctl.submit({ kind: "mcq", choiceIndex: choice });
  };

  // 1–4 / A–D select, Enter submits (outside text fields)
  const keyRef = React.useRef({ choose, submit, count: content.options.length, revealed });
  React.useLayoutEffect(() => {
    keyRef.current = { choose, submit, count: content.options.length, revealed };
  });
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.target instanceof HTMLElement && e.target.closest("[role=dialog]")) return;
      const k = keyRef.current;
      if (k.revealed) return;
      const key = e.key.toUpperCase();
      let idx = -1;
      if (/^[1-9]$/.test(key)) idx = Number(key) - 1;
      else if (/^[A-F]$/.test(key)) idx = key.charCodeAt(0) - 65;
      if (idx >= 0 && idx < k.count) {
        e.preventDefault();
        k.choose(idx);
        optionRefs.current[idx]?.focus();
        return;
      }
      if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        k.submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onOptionKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      const n = (i + 1) % content.options.length;
      choose(n);
      optionRefs.current[n]?.focus();
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      const n = (i - 1 + content.options.length) % content.options.length;
      choose(n);
      optionRefs.current[n]?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (choice === i) submit();
      else choose(i);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[720px] flex-col gap-6 px-5 pt-8 pb-16 sm:px-6 sm:pt-12">
        <QuestionHeader ctl={ctl} item={item} />
        <Markdown className="text-lead font-[450] tracking-[-0.012em] text-pretty [&_p]:text-fg">{content.prompt}</Markdown>

        <div role="radiogroup" aria-label="Answer options" className="flex flex-col gap-2.5">
          {content.options.map((opt, i) => {
            const isSel = selected === i;
            const isCorrect = graded && evaluation?.answerIndex === i;
            const isWrong = graded && isSel && !evaluation?.correct;
            const isLocked = revealed && !graded && isSel;
            const dim = revealed && !isCorrect && !isWrong && !isLocked;
            const out = !revealed && !isSel && ruledOut === i;
            return (
              <button
                key={i}
                ref={(el) => {
                  optionRefs.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSel}
                tabIndex={isSel || (selected === null && i === 0) ? 0 : -1}
                disabled={revealed}
                onClick={() => choose(i)}
                onKeyDown={(e) => onOptionKey(e, i)}
                className={cn(
                  "group relative flex w-full cursor-pointer items-center gap-4 rounded-2xl border bg-surface px-4 py-3.5 text-left transition-[border-color,box-shadow,background,opacity] duration-200 disabled:cursor-default",
                  !revealed && !isSel && "border-line shadow-soft hover:border-line-strong hover:bg-surface-2/50",
                  !revealed && isSel && "border-accent shadow-soft ring-4 ring-accent-soft",
                  isCorrect && "border-success/50 bg-success-soft ring-4 ring-success-soft",
                  isWrong && "border-danger/50 bg-danger-soft",
                  isLocked && "border-accent/60 bg-accent-soft",
                  dim && "border-line opacity-55",
                  out && "opacity-45 shadow-none",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-8 shrink-0 items-center justify-center rounded-xl border font-mono text-small font-semibold transition-colors",
                    !revealed && !isSel && "border-line-strong text-fg-muted group-hover:text-fg",
                    ((!revealed && isSel) || isLocked) && "border-accent-solid bg-accent-solid text-white",
                    isCorrect && "border-success bg-success text-white",
                    isWrong && "border-danger bg-danger text-white",
                    dim && "border-line text-fg-subtle",
                  )}
                  aria-hidden
                >
                  {isCorrect ? <Check weight="bold" className="size-4" /> : isWrong ? <X weight="bold" className="size-4" /> : LETTERS[i]}
                </span>
                <span className="min-w-0 flex-1">
                  <Markdown className={cn("text-body-lg [&_p]:m-0", out && "line-through decoration-fg-subtle")}>{opt}</Markdown>
                </span>
              </button>
            );
          })}
        </div>

        {practice && !revealed && <McqHelp ctl={ctl} itemId={item.id} />}

        {!revealed ? (
          <div className="flex items-center justify-between gap-3 pt-1">
            <SkipQuestionButton ctl={ctl} className="-ml-3" />
            <Button size="lg" onClick={submit} disabled={choice === null || !begun} loading={submitting}>
              Submit
            </Button>
          </div>
        ) : (
          evaluation && (
            <motion.div
              ref={resultRef}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.2, 0.7, 0.2, 1] }}
              className="scroll-mb-6 overflow-hidden rounded-3xl border border-line bg-surface shadow-soft"
            >
              <div className="flex items-start gap-3.5 p-5">
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-9 shrink-0 items-center justify-center rounded-xl",
                    !graded ? "bg-surface-2 text-fg-muted" : evaluation.correct ? "bg-success-soft text-success-fg" : "bg-danger-soft text-danger-fg",
                  )}
                >
                  {!graded ? (
                    <Lock weight="fill" className="size-5" />
                  ) : evaluation.correct ? (
                    <Check weight="bold" className="size-5" />
                  ) : (
                    <X weight="bold" className="size-5" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-body-lg font-semibold tracking-[-0.015em]">
                    {!graded
                      ? "Answer saved"
                      : evaluation.correct
                        ? "Correct"
                        : `Not quite — the answer is ${LETTERS[evaluation.answerIndex] ?? evaluation.answerIndex + 1}`}
                  </p>
                  {!graded ? (
                    <p className="mt-0.5 text-body text-fg-muted">You&apos;ll see how you did in your report.</p>
                  ) : (
                    evaluation.explanation && <Markdown className="mt-1 text-body text-fg-muted">{evaluation.explanation}</Markdown>
                  )}
                </div>
              </div>
              <div className="flex justify-end border-t border-line bg-surface-2/40 px-5 py-3.5">
                <NextButton ctl={ctl} />
              </div>
            </motion.div>
          )
        )}
      </div>
    </div>
  );
}
