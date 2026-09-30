"use client";
import * as React from "react";
import type { InterviewItemView, PublicCodingContent } from "@/lib/types";
import { Markdown } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { SessionController } from "../session-controller";
import { useSession } from "../use-interview-session";
import {
  CopyButton,
  DifficultyLabel,
  isPracticeSession,
  QuestionHeader,
  SectionLabel,
  SkipQuestionButton,
  withSuperscripts,
} from "../item-common";
import { CodingHelp } from "../assist";

/** "Skip question" lives here — at the end of the problem, far from Run / Submit. */
function ProblemFooter({ ctl, itemId }: { ctl: SessionController; itemId: string }) {
  const active = useSession(ctl, (s) => s.currentItem?.id === itemId && s.currentItem.status === "active");
  if (!active) return null;
  return (
    <footer className="flex items-center justify-between gap-3 border-t border-line pt-4">
      <p className="text-caption text-fg-subtle">Can&apos;t get anywhere with this one?</p>
      <SkipQuestionButton ctl={ctl} className="-mr-2" />
    </footer>
  );
}

/**
 * Left pane of a coding item: eyebrow + status, title, practice help, statement, formats, constraints, examples.
 * Memoized — the live bits (status, help, skip) subscribe to the session themselves.
 */
export const ProblemPanel = React.memo(function ProblemPanel({
  ctl,
  item,
  content,
  className,
}: {
  ctl: SessionController;
  item: InterviewItemView;
  content: PublicCodingContent;
  className?: string;
}) {
  const practice = isPracticeSession(ctl);
  return (
    <div className={cn("h-full overflow-y-auto", className)}>
      <article className="mx-auto flex max-w-[680px] flex-col gap-6 px-5 pt-6 pb-8 sm:px-6">
        <header className="flex flex-col gap-4">
          <QuestionHeader ctl={ctl} item={item} />
          <div className="flex flex-col gap-1">
            <h1 className="text-title-sm font-semibold tracking-[-0.025em] text-balance sm:text-title">{content.title}</h1>
            {!practice && <DifficultyLabel difficulty={item.difficulty} />}
          </div>
        </header>

        {practice && <CodingHelp ctl={ctl} itemId={item.id} />}

        <Markdown className="text-body-lg">{withSuperscripts(content.statement)}</Markdown>

        {(content.inputFormat || content.outputFormat) && (
          <section className="grid gap-4">
            {content.inputFormat && (
              <div className="flex flex-col gap-1.5">
                <SectionLabel>Input</SectionLabel>
                <Markdown className="text-body text-fg-muted">{withSuperscripts(content.inputFormat)}</Markdown>
              </div>
            )}
            {content.outputFormat && (
              <div className="flex flex-col gap-1.5">
                <SectionLabel>Output</SectionLabel>
                <Markdown className="text-body text-fg-muted">{withSuperscripts(content.outputFormat)}</Markdown>
              </div>
            )}
          </section>
        )}

        {content.constraints.length > 0 && (
          <section className="flex flex-col gap-2">
            <SectionLabel>Constraints</SectionLabel>
            <ul className="flex flex-col gap-1.5">
              {content.constraints.map((c, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="mt-[9px] size-1 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
                  <Markdown className="text-body text-fg-muted [&_code]:text-fg">{withSuperscripts(c, true)}</Markdown>
                </li>
              ))}
            </ul>
          </section>
        )}

        {content.examples.length > 0 && (
          <section className="flex flex-col gap-3">
            <SectionLabel>{content.examples.length === 1 ? "Example" : "Examples"}</SectionLabel>
            {content.examples.map((ex, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-line bg-surface">
                <div className="grid gap-px bg-line sm:grid-cols-2">
                  <IoBlock label="Input" value={ex.input} />
                  <IoBlock label="Output" value={ex.output} />
                </div>
                {ex.explanation && (
                  <div className="border-t border-line px-3.5 py-2.5">
                    <Markdown className="text-small text-fg-muted">{withSuperscripts(ex.explanation)}</Markdown>
                  </div>
                )}
              </div>
            ))}
          </section>
        )}

        <ProblemFooter ctl={ctl} itemId={item.id} />
      </article>
    </div>
  );
});

function IoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="group relative bg-surface-2/60 dark:bg-surface-2/40">
      <div className="flex items-center justify-between pt-1.5 pr-1.5 pl-3.5">
        <span className="text-micro font-medium tracking-[0.06em] text-fg-subtle uppercase">{label}</span>
        <CopyButton
          text={value}
          label={`Copy ${label.toLowerCase()}`}
          className="opacity-70 group-hover:opacity-100 focus-visible:opacity-100"
        />
      </div>
      <pre className="overflow-x-auto px-3.5 pt-0.5 pb-3 font-mono text-small whitespace-pre text-fg">{value || " "}</pre>
    </div>
  );
}
