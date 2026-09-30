"use client";
import * as React from "react";
import { ArrowRight, Check, Copy, FlagCheckered, SkipForward } from "@/components/icons";
import type { Difficulty, InterviewItemView } from "@/lib/types";
import { Button, Tooltip } from "@/components/ui";
import { cn } from "@/lib/utils";
import { DIFFICULTY_LABELS, KIND_META } from "./meta";
import type { SessionController } from "./session-controller";
import { useSession } from "./use-interview-session";
import { ConfirmSheet } from "./confirm-sheet";
import { StatusIndicator, useRoomStatus } from "./status";

/** Untimed practice session (open-ended, help available, results shown as you go). */
export function isPracticeSession(ctl: SessionController): boolean {
  return ctl.initial.mode === "practice";
}

const DIFF_TEXT: Record<Difficulty, string> = {
  1: "text-success-fg",
  2: "text-success-fg",
  3: "text-warning-fg",
  4: "text-danger-fg",
  5: "text-danger-fg",
};

/** One subtle difficulty word ("Easy", "Medium", …), tinted by level (AA text colours). */
export function DifficultyLabel({ difficulty, className }: { difficulty: Difficulty; className?: string }) {
  return <span className={cn("text-small font-medium", DIFF_TEXT[difficulty], className)}>{DIFFICULTY_LABELS[difficulty]}</span>;
}

/** "Question 2 of 3 · Explain out loud" (mock) or "Question 7 · Coding · Medium" (practice). */
export function useQuestionEyebrow(ctl: SessionController, item: InterviewItemView): string {
  const total = useSession(ctl, (s) => Math.max(s.totalItems, s.items.length));
  // behavioral questions are stories, not concept checks
  const kind = ctl.initial.mode === "behavioral" && item.kind === "conceptual" ? "Tell a story" : KIND_META[item.kind].label;
  if (isPracticeSession(ctl)) return `Question ${item.seq} · ${kind} · ${DIFFICULTY_LABELS[item.difficulty]}`;
  return total > 0 ? `Question ${item.seq} of ${total} · ${kind}` : `Question ${item.seq} · ${kind}`;
}

/** Eyebrow + the room status pill, above the question in main. */
export function QuestionHeader({
  ctl,
  item,
  className,
}: {
  ctl: SessionController;
  item: InterviewItemView;
  className?: string;
}) {
  const eyebrow = useQuestionEyebrow(ctl, item);
  const status = useRoomStatus(ctl);
  return (
    <div className={cn("flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-2", className)}>
      <p className="text-small font-medium text-fg-muted">{eyebrow}</p>
      <StatusIndicator status={status} variant="pill" />
    </div>
  );
}

const SUP: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "-": "⁻",
};

/** "2·10^5" → "2·10⁵", "10^{-6}" → "10⁻⁶". `all` also handles any digit base ("2^20"); otherwise only powers of ten. */
export function withSuperscripts(text: string, all = false): string {
  const re = all ? /(\d)\^\{?(-?\d{1,3})\}?/g : /(10)\^\{?(-?\d{1,3})\}?/g;
  return text.replace(re, (_, base: string, exp: string) => base + [...exp].map((c) => SUP[c] ?? c).join(""));
}

export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <Tooltip content={copied ? "Copied" : label}>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => setCopied(true));
        }}
        aria-label={copied ? "Copied" : label}
        className={cn(
          "inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-fg-subtle transition-colors hover:bg-surface-3 hover:text-fg",
          className,
        )}
      >
        {copied ? <Check weight="bold" className="size-4 text-success-fg" /> : <Copy className="size-4" />}
      </button>
    </Tooltip>
  );
}

/** Primary CTA once an item is done: "Next question →" (or "Finish interview" after the last planned one). */
export function NextButton({
  ctl,
  size = "md",
  short = false,
  className,
}: {
  ctl: SessionController;
  size?: "sm" | "md" | "lg";
  /** "Next" on phones (tight toolbars) */
  short?: boolean;
  className?: string;
}) {
  const isLast = useSession(ctl, (s) => s.isLast);
  const advancing = useSession(ctl, (s) => s.advancing);
  const finishing = useSession(ctl, (s) => s.finish !== null);
  return (
    <Button
      size={size}
      className={className}
      loading={advancing}
      disabled={finishing}
      onClick={() => (isLast ? void ctl.finish("done") : void ctl.next())}
    >
      {isLast ? (
        <>
          {!advancing && <FlagCheckered />}
          Finish interview
        </>
      ) : (
        <>
          {short ? (
            <>
              <span className="hidden sm:inline">Next question</span>
              <span className="sm:hidden">Next</span>
            </>
          ) : (
            "Next question"
          )}
          {!advancing && <ArrowRight />}
        </>
      )}
    </Button>
  );
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h3 className={cn("text-micro font-semibold tracking-[0.08em] text-fg-subtle uppercase", className)}>{children}</h3>;
}

/** Whether "Skip question" makes sense right now (an active item, nothing in flight). */
export function useCanSkip(ctl: SessionController): boolean {
  return useSession(
    ctl,
    (s) => s.begun && !s.advancing && !s.submitting && s.finish === null && s.currentItem?.status === "active",
  );
}

/** Confirm before skipping; `next` with the active item skips it server-side. */
export function SkipQuestionDialog({
  ctl,
  open,
  onOpenChange,
}: {
  ctl: SessionController;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const isLast = useSession(ctl, (s) => s.isLast);
  const practice = isPracticeSession(ctl);
  return (
    <ConfirmSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Skip this question?"
      description={
        practice
          ? "You'll get a new one. Skipped questions don't count as solved."
          : isLast
            ? "It counts as unanswered, and the interview wraps up."
            : "It counts as unanswered, and you can't come back to it."
      }
      cancelLabel="Keep working"
      confirmLabel={isLast ? "Skip & finish" : "Skip question"}
      confirmIcon={<SkipForward />}
      onConfirm={() => void ctl.next()}
    />
  );
}

/** Quiet "Skip question" (with a confirm). Kept away from the primary action it could be mistaken for. */
export function SkipQuestionButton({ ctl, className }: { ctl: SessionController; className?: string }) {
  const [open, setOpen] = React.useState(false);
  const canSkip = useCanSkip(ctl);
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        disabled={!canSkip}
        className={cn("text-fg-muted", className)}
      >
        <SkipForward />
        Skip question
      </Button>
      <SkipQuestionDialog ctl={ctl} open={open} onOpenChange={setOpen} />
    </>
  );
}
