"use client";
import * as React from "react";
import { motion } from "motion/react";
import { Check, CircleAlert, CircleCheck, CircleX, Lock, Minus } from "@/components/icons";
import type { CodingEvaluation, ConceptualEvaluation } from "@/lib/types";
import { cn } from "@/lib/utils";

const rise = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, ease: [0.2, 0.7, 0.2, 1] as const },
};

type Tone = "success" | "warning" | "danger" | "neutral";
const TONE_TILE: Record<Tone, string> = {
  success: "bg-success-soft text-success-fg",
  warning: "bg-warning-soft text-warning-fg",
  danger: "bg-danger-soft text-danger-fg",
  neutral: "bg-surface-2 text-fg-muted",
};

function ResultRow({
  tone,
  icon,
  headline,
  detail,
  footer,
  mono = false,
}: {
  tone: Tone;
  icon: React.ReactNode;
  headline: string;
  detail: string | null;
  footer?: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
      <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl", TONE_TILE[tone])} aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body-lg font-semibold tracking-[-0.015em]">{headline}</p>
        {detail && <p className={cn("mt-0.5 text-small text-fg-muted", mono && "font-mono")}>{detail}</p>}
      </div>
      {footer && <div className="shrink-0">{footer}</div>}
    </div>
  );
}

/**
 * Coding submission. Practice: pass/fail and the measured complexity. Mock interviews stay neutral mid-session
 * (no scores) — the breakdown is in the report.
 */
export function CodingEvaluationPanel({
  evaluation,
  footer,
  practice = false,
}: {
  evaluation: CodingEvaluation;
  footer?: React.ReactNode;
  practice?: boolean;
}) {
  if (!practice) {
    return (
      <motion.div {...rise}>
        <ResultRow
          tone="neutral"
          icon={<Lock weight="fill" className="size-5" />}
          headline="Solution submitted"
          detail="Your code is locked in. You'll see how it did in your report."
          footer={footer}
        />
      </motion.div>
    );
  }
  const { run } = evaluation;
  const compileError = run.status === "compile_error";
  const allPassed = !compileError && run.total > 0 && run.passed === run.total;
  const complexity = evaluation.complexity?.estimated;
  const tone: Tone = allPassed ? "success" : compileError || run.passed === 0 ? "danger" : "warning";
  const Icon = allPassed ? CircleCheck : tone === "danger" ? CircleX : CircleAlert;
  const headline = compileError ? "Your code didn't compile" : allPassed ? "Solved — all tests passed" : `${run.passed} of ${run.total} tests passed`;
  // never claim a complexity for code that passes nothing
  const detail =
    complexity && complexity !== "unknown" && !compileError && run.passed > 0
      ? `Time complexity: ${complexity}`
      : run.status === "runtime_error"
        ? "Some tests hit a runtime error."
        : run.status === "timeout"
          ? "Some tests ran out of time."
          : null;
  return (
    <motion.div {...rise}>
      <ResultRow tone={tone} icon={<Icon weight="fill" className="size-5" />} headline={headline} detail={detail} mono={detail?.startsWith("Time") ?? false} footer={footer} />
    </motion.div>
  );
}

function verdict(score: number): { label: string; tone: Tone } {
  if (score >= 0.7) return { label: "Strong answer", tone: "success" };
  if (score >= 0.4) return { label: "Partly there", tone: "warning" };
  return { label: "Needs more", tone: "danger" };
}

/**
 * Explained answer. Practice: a verdict, Mira's feedback and which key points were covered / missed.
 * Mock interviews: just "saved" — judgement waits for the report.
 */
export function ConceptualEvaluationPanel({
  evaluation,
  footer,
  practice = false,
}: {
  evaluation: ConceptualEvaluation;
  footer?: React.ReactNode;
  practice?: boolean;
}) {
  const v = verdict(evaluation.score);
  return (
    <motion.div {...rise} className="overflow-hidden rounded-3xl border border-line bg-surface shadow-soft">
      {practice ? (
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start gap-4">
            <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl", TONE_TILE[v.tone])} aria-hidden>
              {v.tone === "success" ? <CircleCheck weight="fill" className="size-5" /> : <CircleAlert weight="fill" className="size-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-body-lg font-semibold tracking-[-0.015em]">{v.label}</p>
              {evaluation.feedback && <p className="mt-0.5 text-body text-pretty text-fg-muted">{evaluation.feedback}</p>}
            </div>
          </div>
          {(evaluation.coveredPoints.length > 0 || evaluation.missedPoints.length > 0) && (
            <ul className="flex flex-col gap-1.5 border-t border-line pt-4">
              {evaluation.coveredPoints.map((p, i) => (
                <li key={`c${i}`} className="flex items-start gap-2.5 text-body text-fg">
                  <Check weight="bold" className="mt-1 size-3.5 shrink-0 text-success-fg" aria-label="Covered" />
                  <span>{p}</span>
                </li>
              ))}
              {evaluation.missedPoints.map((p, i) => (
                <li key={`m${i}`} className="flex items-start gap-2.5 text-body text-fg-muted">
                  <Minus weight="bold" className="mt-1 size-3.5 shrink-0 text-fg-subtle" aria-label="Missed" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <ResultRow
          tone="neutral"
          icon={<Check weight="bold" className="size-5" />}
          headline="Answer saved"
          detail="You'll see how it landed in your report."
        />
      )}
      {footer && <div className="flex justify-end border-t border-line bg-surface-2/40 px-5 py-3.5">{footer}</div>}
    </motion.div>
  );
}
