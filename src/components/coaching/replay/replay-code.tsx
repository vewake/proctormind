"use client";
import * as React from "react";
import { ArrowLeft, ArrowRight, Check, Code2, ListChecks, MessagesSquare } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ReplayFrame, ReplayItem } from "@/lib/coaching";
import { LANGUAGE_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { diffLines } from "./diff";
import { clock } from "./meta";

const KIND_LABEL = { coding: "Coding", mcq: "Multiple choice", conceptual: "Explain out loud" } as const;
const KIND_ICON = { coding: Code2, mcq: ListChecks, conceptual: MessagesSquare } as const;

/**
 * Left pane of the replay: the question in focus at the scrubber position. Coding items show the editor as it
 * was at that moment, with lines changed since the previous frame highlighted; other items show the answer.
 */
export function ReplayItemPanel({
  item,
  frames,
  t,
  showResults,
  onSeek,
}: {
  item: ReplayItem | null;
  frames: ReplayFrame[];
  t: number;
  showResults: boolean;
  onSeek: (t: number) => void;
}) {
  if (!item) {
    return (
      <div className="flex h-full min-h-60 items-center justify-center rounded-2xl border border-line bg-surface p-8 text-center text-body text-fg-muted">
        No questions were opened in this session.
      </div>
    );
  }
  const Icon = KIND_ICON[item.kind];
  return (
    <section
      aria-label="Question and code"
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-soft"
    >
      <div className="flex flex-col gap-2 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">
            <Icon aria-hidden />
            Q{item.seq} · {KIND_LABEL[item.kind]}
          </Badge>
          {item.status === "skipped" && <Badge tone="warning">Skipped</Badge>}
          {showResults && item.result && (
            <Badge tone={item.score != null && item.score >= 70 ? "success" : item.score != null && item.score < 40 ? "danger" : "neutral"}>
              {item.result}
            </Badge>
          )}
          {item.hints > 0 && <Badge tone="info">{item.hints === 1 ? "1 hint" : `${item.hints} hints`}</Badge>}
          {item.solutionViewed && <Badge tone="info">Solution viewed</Badge>}
        </div>
        <h2 className="text-body-lg font-semibold tracking-[-0.015em] text-fg">{item.title}</h2>
        {item.prompt && <p className="line-clamp-2 text-small text-fg-muted">{item.prompt}</p>}
      </div>
      {item.kind === "coding" ? (
        <CodeFrames frames={frames} t={t} onSeek={onSeek} />
      ) : (
        <AnswerView item={item} />
      )}
    </section>
  );
}

function CodeFrames({ frames, t, onSeek }: { frames: ReplayFrame[]; t: number; onSeek: (t: number) => void }) {
  let idx = 0;
  for (let i = 0; i < frames.length; i++) if (frames[i].t <= t) idx = i;
  const frame = frames[idx] ?? null;
  const prev = idx > 0 ? frames[idx - 1] : null;
  const diff = React.useMemo(() => (frame ? diffLines(prev?.code ?? null, frame.code) : null), [frame, prev]);
  if (!frame || !diff) {
    return <p className="p-5 text-body text-fg-muted">No code was written for this question.</p>;
  }
  const lines = frame.code.split("\n");
  const before = frame.t > t; // scrubber is before the first frame of this item
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface-2/60 px-4 py-2 sm:px-5">
        <span className="text-small font-medium text-fg">{frame.label}</span>
        <span className="text-caption text-fg-subtle tabular-nums">{clock(frame.t)}</span>
        {prev && (diff.added > 0 || diff.removed > 0) && (
          <span className="text-caption tabular-nums text-fg-muted">
            {diff.added > 0 && <span className="text-success-fg">+{diff.added}</span>}
            {diff.added > 0 && diff.removed > 0 && " "}
            {diff.removed > 0 && <span className="text-danger-fg">−{diff.removed}</span>}
            <span className="sr-only"> lines changed since the previous version</span>
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          <span className="mr-1 text-caption text-fg-subtle tabular-nums">
            {idx + 1} / {frames.length}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous code version"
            disabled={idx === 0}
            onClick={() => onSeek(frames[idx - 1].t)}
          >
            <ArrowLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next code version"
            disabled={idx >= frames.length - 1}
            onClick={() => onSeek(frames[idx + 1].t)}
          >
            <ArrowRight />
          </Button>
        </span>
      </div>
      <div className={cn("min-h-0 flex-1 overflow-auto bg-[var(--editor-bg)] py-3", before && "opacity-60")}>
        <pre className="min-w-max font-mono text-small leading-6" aria-label={`${LANGUAGE_LABELS[frame.language]} code`}>
          {lines.map((line, i) => (
            <div
              key={i}
              className={cn(
                "flex border-l-2 pr-5",
                diff.changed[i] ? "border-success bg-success-soft" : "border-transparent",
              )}
            >
              <span aria-hidden className="w-11 shrink-0 pr-3 text-right text-fg-subtle select-none tabular-nums">
                {i + 1}
              </span>
              <code className="whitespace-pre text-fg">{line || " "}</code>
            </div>
          ))}
        </pre>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 text-caption text-fg-subtle sm:px-5">
        <span>{LANGUAGE_LABELS[frame.language]}</span>
        {prev && diff.added > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block size-2 rounded-sm bg-success" />
            Changed since the previous version
          </span>
        )}
      </div>
    </>
  );
}

function AnswerView({ item }: { item: ReplayItem }) {
  const a = item.answer;
  if (a?.kind === "mcq") {
    return (
      <ul className="flex flex-col gap-2 overflow-auto p-4 sm:p-5">
        {a.options.map((opt, i) => {
          const chosen = a.choiceIndex === i;
          const correct = a.answerIndex === i;
          return (
            <li
              key={i}
              className={cn(
                "flex items-start gap-3 rounded-xl border px-3.5 py-2.5 text-body",
                correct ? "border-success/50 bg-success-soft" : chosen ? "border-accent/50 bg-accent-soft" : "border-line",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border text-micro font-semibold",
                  correct ? "border-success bg-success text-white" : chosen ? "border-accent text-accent" : "border-line-strong text-fg-subtle",
                )}
              >
                {correct ? <Check className="size-3" weight="bold" /> : String.fromCharCode(65 + i)}
              </span>
              <span className="min-w-0 flex-1 text-fg">{opt}</span>
              {chosen && <span className="shrink-0 text-caption font-medium text-fg-muted">Your pick</span>}
            </li>
          );
        })}
      </ul>
    );
  }
  const text = a?.kind === "conceptual" ? a.text.trim() : "";
  return (
    <div className="flex-1 overflow-auto p-4 sm:p-5">
      <p className="text-caption font-medium text-fg-subtle">Your written answer</p>
      {text ? (
        <p className="mt-2 text-body whitespace-pre-wrap text-fg">{text}</p>
      ) : (
        <p className="mt-2 text-body text-fg-muted">Answered out loud — follow along in the transcript.</p>
      )}
    </div>
  );
}
