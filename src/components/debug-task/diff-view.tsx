"use client";
import * as React from "react";
import { ChatCenteredText, CircleAlert, CircleCheck, FileCode, Trash2 } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { REVIEW_CATEGORY_LABELS, parseUnifiedDiff, type DiffLine, type ReviewIssueResult } from "@/lib/formats";
import { cn } from "@/lib/utils";

/**
 * Unified diff viewer. Read-only (the "what was wrong" reveal), or interactive for code review: click a line
 * (or its line number) to leave a comment there; comments and, after grading, found / missed issues render
 * inline under their line.
 */

export interface DiffComment {
  index: number;
  file: string;
  line: number;
  text: string;
}

interface DiffViewProps {
  diff: string;
  comments?: DiffComment[];
  onAddComment?: (file: string, line: number, text: string) => void;
  onRemoveComment?: (index: number) => void;
  /** graded issues, shown under their last line */
  issues?: ReviewIssueResult[];
  className?: string;
}

/** New-file line a comment on this row attaches to (removed lines use the next surviving line). */
function anchorLines(lines: DiffLine[]): (number | null)[] {
  const out: (number | null)[] = lines.map((l) => l.newNo);
  let next: number | null = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (out[i] !== null) next = out[i];
    else out[i] = next;
  }
  let prev: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (out[i] !== null) prev = out[i];
    else out[i] = prev;
  }
  return out;
}

function Composer({ onSave, onCancel, line }: { onSave: (text: string) => void; onCancel: () => void; line: number }) {
  const [text, setText] = React.useState("");
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => ref.current?.focus(), []);
  const save = () => text.trim() && onSave(text.trim());
  return (
    <div className="border-y border-line bg-surface px-3 py-3 font-sans sm:px-4">
      <label className="sr-only" htmlFor={`composer-${line}`}>
        Comment on line {line}
      </label>
      <textarea
        id={`composer-${line}`}
        ref={ref}
        value={text}
        maxLength={1000}
        rows={3}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
        }}
        placeholder="What's the problem here, and what would you change?"
        className="w-full resize-y rounded-xl border border-line-strong bg-surface px-3 py-2 text-body text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-4 focus:ring-accent-soft"
      />
      <div className="mt-2 flex items-center justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" className="bg-accent-solid hover:bg-accent-solid-hover" onClick={save} disabled={!text.trim()}>
          Add comment
        </Button>
      </div>
    </div>
  );
}

function CommentCard({ c, onRemove }: { c: DiffComment; onRemove?: () => void }) {
  return (
    <div className="flex items-start gap-2.5 border-y border-line bg-accent-soft/40 px-3 py-2.5 font-sans sm:px-4">
      <ChatCenteredText className="mt-0.5 size-4 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-small whitespace-pre-wrap text-fg">{c.text}</p>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="cursor-pointer rounded-full p-1 text-fg-subtle hover:bg-surface-2 hover:text-danger-fg"
          aria-label={`Delete comment on line ${c.line}`}
        >
          <Trash2 className="size-4" />
        </button>
      )}
    </div>
  );
}

const SEVERITY_TONE = { high: "danger", medium: "warning", low: "neutral" } as const;
const SEVERITY_TEXT = { high: "text-danger-fg", medium: "text-warning-fg", low: "" } as const;

export function IssueCard({ issue, className }: { issue: ReviewIssueResult; className?: string }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 border-y px-3 py-2.5 font-sans sm:px-4",
        issue.found ? "border-success/25 bg-success-soft" : "border-warning/25 bg-warning-soft",
        className,
      )}
    >
      {issue.found ? (
        <CircleCheck weight="fill" className="mt-0.5 size-4 shrink-0 text-success-fg" />
      ) : (
        <CircleAlert weight="fill" className="mt-0.5 size-4 shrink-0 text-warning-fg" />
      )}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 text-small font-semibold text-fg">
          {issue.title}
          <Badge tone={SEVERITY_TONE[issue.severity]} className={cn("text-micro", SEVERITY_TEXT[issue.severity])}>
            {issue.severity === "high" ? "Serious" : issue.severity === "medium" ? "Moderate" : "Minor"}
          </Badge>
          <Badge tone="outline" className="text-micro">
            {REVIEW_CATEGORY_LABELS[issue.category]}
          </Badge>
          <span className={cn("text-caption font-medium", issue.found ? "text-success-fg" : "text-warning-fg")}>
            {issue.found ? "You caught this" : "Missed"}
          </span>
        </p>
        <p className="mt-1 text-small text-fg-muted">{issue.explanation}</p>
      </div>
    </div>
  );
}

/** Width of a horizontally scrolling box, so inline cards can span exactly the visible part. */
function useBoxWidth(): [React.RefCallback<HTMLDivElement>, number | null] {
  const [width, setWidth] = React.useState<number | null>(null);
  const observer = React.useRef<ResizeObserver | null>(null);
  const ref = React.useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!el) return;
    observer.current = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.current.observe(el);
  }, []);
  return [ref, width];
}

function Inline({ width, children }: { width: number | null; children: React.ReactNode }) {
  return (
    <div className="sticky left-0" style={width ? { width } : undefined}>
      {children}
    </div>
  );
}

export function DiffView({ diff, comments = [], onAddComment, onRemoveComment, issues, className }: DiffViewProps) {
  const files = React.useMemo(() => parseUnifiedDiff(diff), [diff]);
  const [active, setActive] = React.useState<{ file: string; line: number } | null>(null);
  const [boxRef, boxWidth] = useBoxWidth();
  const interactive = Boolean(onAddComment);

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {files.map((f) => {
        const adds = f.hunks.reduce((a, h) => a + h.lines.filter((l) => l.type === "add").length, 0);
        const dels = f.hunks.reduce((a, h) => a + h.lines.filter((l) => l.type === "del").length, 0);
        return (
          <div key={f.path} className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="flex items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-2">
              <FileCode className="size-4 shrink-0 text-fg-subtle" />
              <span className="min-w-0 truncate font-mono text-caption font-medium text-fg">{f.path}</span>
              <span className="ml-auto shrink-0 font-mono text-micro">
                <span className="text-success-fg">+{adds}</span> <span className="text-danger-fg">−{dels}</span>
              </span>
            </div>
            <div className="overflow-x-auto" ref={boxRef}>
              <div className="min-w-max font-mono text-caption leading-[1.7]">
                {f.hunks.map((h, hi) => {
                  const anchors = anchorLines(h.lines);
                  return (
                    <div key={hi}>
                      <div className="bg-info-soft/60 px-3 py-0.5 text-micro text-fg-subtle">{h.header.replace(/^(@@[^@]*@@).*$/, "$1")}</div>
                      {h.lines.map((l, li) => {
                        const at = anchors[li];
                        // attach comments / issues / the composer to the LAST row carrying that new-file line
                        const lastForLine = at !== null && anchors.findLastIndex((x) => x === at) === li;
                        const here = lastForLine ? comments.filter((c) => c.file === f.path && c.line === at) : [];
                        const graded = lastForLine && issues ? issues.filter((x) => x.file === f.path && x.endLine === at) : [];
                        const composing = lastForLine && active?.file === f.path && active.line === at;
                        const open = () => interactive && at !== null && setActive({ file: f.path, line: at });
                        return (
                          <React.Fragment key={li}>
                            <div
                              onClick={open}
                              className={cn(
                                "group flex",
                                l.type === "add" && "bg-success-soft",
                                l.type === "del" && "bg-danger-soft",
                                interactive && "cursor-pointer hover:brightness-[0.97] dark:hover:brightness-125",
                              )}
                            >
                              <span className="flex shrink-0">
                                <span className="w-9 shrink-0 px-1.5 text-right text-fg-subtle select-none">{l.oldNo ?? ""}</span>
                                {interactive && at !== null ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      open();
                                    }}
                                    className="w-9 shrink-0 cursor-pointer px-1.5 text-right text-fg-subtle select-none group-hover:text-accent focus-visible:text-accent"
                                    aria-label={`Comment on line ${at}`}
                                  >
                                    {l.newNo ?? ""}
                                  </button>
                                ) : (
                                  <span className="w-9 shrink-0 px-1.5 text-right text-fg-subtle select-none">{l.newNo ?? ""}</span>
                                )}
                              </span>
                              <span
                                className={cn(
                                  "w-5 shrink-0 text-center select-none",
                                  l.type === "add" ? "text-success-fg" : l.type === "del" ? "text-danger-fg" : "text-fg-subtle",
                                )}
                                aria-hidden
                              >
                                {l.type === "add" ? "+" : l.type === "del" ? "−" : ""}
                              </span>
                              <span className="pr-6 whitespace-pre text-fg">{l.text || " "}</span>
                            </div>
                            {here.map((c) => (
                              <Inline key={`c${c.index}`} width={boxWidth}>
                                <CommentCard c={c} onRemove={onRemoveComment ? () => onRemoveComment(c.index) : undefined} />
                              </Inline>
                            ))}
                            {graded.map((x) => (
                              <Inline key={`i${x.id}`} width={boxWidth}>
                                <IssueCard issue={x} />
                              </Inline>
                            ))}
                            {composing && onAddComment && at !== null && (
                              <Inline width={boxWidth}>
                                <Composer
                                  line={at}
                                  onCancel={() => setActive(null)}
                                  onSave={(text) => {
                                    onAddComment(f.path, at, text);
                                    setActive(null);
                                  }}
                                />
                              </Inline>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
