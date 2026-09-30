"use client";
import * as React from "react";
import {
  ArrowRight,
  Clock,
  FileText,
  Gauge,
  InfinityIcon,
  Lightbulb,
  ListChecks,
  Mic,
  Target,
  type IconType,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { practiceTopic } from "@/lib/roles";
import { INTERVIEW_MODES, PRACTICE_DIFFICULTIES, type InterviewMode, type PracticeSettings } from "@/lib/types";
import { cn } from "@/lib/utils";
import { KIND_META, MODE_META } from "../meta";
import { ALL_KINDS, type SetupTrack } from "./setup-params";
import { UsageInline } from "@/components/usage/usage-inline";

export interface SetupChoice {
  track: SetupTrack;
  practice: PracticeSettings;
  mode: InterviewMode;
  duration: number;
  roleTitle: string;
}

function listSentence(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** "Graphs, Dynamic programming +2" or "Mix for ML Engineer". */
export function topicsSummary(choice: SetupChoice, max = 2): string {
  const labels = choice.practice.topics.map((t) => practiceTopic(t)?.label).filter((l): l is string => !!l);
  if (labels.length === 0) return `Mix for ${choice.roleTitle}`;
  return labels.length > max ? `${labels.slice(0, max).join(", ")} +${labels.length - max}` : labels.join(", ");
}

/** One line for the mobile start bar. */
export function oneLiner(choice: SetupChoice): { title: string; detail: string } {
  if (choice.track === "practice") {
    return {
      title: "Untimed practice",
      detail: `${PRACTICE_DIFFICULTIES[choice.practice.difficulty].label} · ${topicsSummary(choice, 1)}`,
    };
  }
  return { title: MODE_META[choice.mode].short, detail: `${choice.duration} min · timed` };
}

function Line({ icon: Icon, children }: { icon: IconType; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg-muted">
        <Icon className="size-3.5" aria-hidden />
      </span>
      <span className="min-w-0 text-small leading-relaxed text-fg">{children}</span>
    </li>
  );
}

/** Right-column "What to expect" card (desktop). */
export function SummaryCard({
  choice,
  action,
  className,
}: {
  choice: SetupChoice;
  /** the start button, pinned to the bottom of the card */
  action?: React.ReactNode;
  className?: string;
}) {
  const practice = choice.track === "practice";
  const meta = MODE_META[choice.mode];
  const kinds = choice.practice.kinds.map((k) => KIND_META[k].label.toLowerCase());
  const difficulty = PRACTICE_DIFFICULTIES[choice.practice.difficulty];

  return (
    <Card className={cn("p-5", className)}>
      <p className="text-caption font-semibold tracking-[0.06em] text-fg-subtle uppercase">What to expect</p>
      <p className="mt-2 text-title-sm font-semibold tracking-[-0.02em] text-fg">
        {practice ? "Untimed practice" : INTERVIEW_MODES[choice.mode].label}
      </p>
      <p className="mt-1 text-small text-pretty text-fg-muted">
        {practice
          ? "Keep going until you're satisfied. Feedback after every answer."
          : "Like the real thing: timed, with follow-up questions and a full report."}
      </p>
      <ul className="mt-5 flex flex-col gap-3">
        {practice ? (
          <>
            <Line icon={InfinityIcon}>No timer — stop whenever you like</Line>
            <Line icon={Gauge}>
              <span className="font-medium">{difficulty.label}</span>
              <span className="text-fg-muted"> · {difficulty.blurb}</span>
            </Line>
            <Line icon={ListChecks}>
              {kinds.length === ALL_KINDS.length ? "All question types" : listSentence(kinds).replace(/^\w/, (c) => c.toUpperCase())}
            </Line>
            <Line icon={Target}>{topicsSummary(choice, 3)}</Line>
            <Line icon={Lightbulb}>Hints and worked solutions when you&apos;re stuck</Line>
          </>
        ) : (
          <>
            <Line icon={Clock}>
              <span className="font-medium">{choice.duration} minutes</span>
              <span className="text-fg-muted"> · the clock starts at Begin</span>
            </Line>
            <Line icon={ListChecks}>{meta.expect.split(" · ")[0]}</Line>
            <Line icon={Mic}>{meta.voiceOnly ? "Voice only — no editor" : "Think out loud; Mira asks follow-ups"}</Line>
            <Line icon={FileText}>A report on what you understood, at the end</Line>
          </>
        )}
      </ul>
      {practice && choice.practice.kinds.includes("coding") ? (
        <UsageInline kind="coding" className="mt-4" />
      ) : (
        <UsageInline kind="sessions" className="mt-4" />
      )}
      {action && <div className="mt-5 border-t border-line pt-5">{action}</div>}
    </Card>
  );
}

/** Phones: the start button stays reachable at the bottom of the screen. */
export function MobileStartBar({
  choice,
  label,
  onStart,
  loading,
}: {
  choice: SetupChoice;
  label: string;
  onStart: () => void;
  loading: boolean;
}) {
  const line = oneLiner(choice);
  return (
    <div className="glass-strong fixed inset-x-0 bottom-0 z-30 border-t border-line pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 sm:px-6">
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="truncate text-small font-semibold text-fg">{line.title}</p>
          <p className="truncate text-caption text-fg-muted">{line.detail}</p>
        </div>
        <Button size="lg" onClick={onStart} loading={loading} className="px-5">
          {label}
          {!loading && <ArrowRight />}
        </Button>
      </div>
    </div>
  );
}
