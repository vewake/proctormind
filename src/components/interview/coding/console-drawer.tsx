"use client";
import * as React from "react";
import { ChevronUp, Play } from "@/components/icons";
import type { CodingEvaluation, RunResult } from "@/lib/types";
import { Button, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from "@/components/ui";
import { cn } from "@/lib/utils";
import { CodingEvaluationPanel } from "../evaluation";
import { CompileError, RUN_STATUS_LABEL, TestResults } from "./test-results";

export type ConsoleTab = "results" | "custom" | "submission";

const HEADER_H = 44;
const MIN_H = 150;

export function ConsoleDrawer({
  open,
  onOpenChange,
  tab,
  onTab,
  height,
  onHeight,
  runResult,
  runKey,
  running,
  runnerUnavailable,
  customInput,
  onCustomInput,
  customResult,
  onRunCustom,
  evaluation,
  practice = false,
  submitFooter,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tab: ConsoleTab;
  onTab: (t: ConsoleTab) => void;
  height: number;
  onHeight: (h: number) => void;
  runResult: RunResult | null;
  runKey: number;
  running: boolean;
  runnerUnavailable: boolean;
  customInput: string;
  onCustomInput: (v: string) => void;
  customResult: RunResult | null;
  onRunCustom: () => void;
  evaluation: CodingEvaluation | null;
  /** practice shows pass / fail; mock interviews stay neutral */
  practice?: boolean;
  submitFooter?: React.ReactNode;
}) {
  const sectionRef = React.useRef<HTMLElement>(null);
  const [dragging, setDragging] = React.useState(false);

  const maxHeight = () => {
    const parent = sectionRef.current?.parentElement;
    return Math.max(MIN_H + 40, (parent?.clientHeight ?? 800) - 120);
  };
  const clampH = (h: number) => Math.round(Math.min(maxHeight(), Math.max(MIN_H, h)));

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!open) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setDragging(true);
    const move = (ev: PointerEvent) => onHeight(clampH(startH + (startY - ev.clientY)));
    const up = () => {
      setDragging(false);
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const onHandleKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      onHeight(clampH(height + 32));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      onHeight(clampH(height - 32));
    }
  };

  const summary =
    runResult && runResult.status !== "compile_error" ? (
      <span
        className={cn(
          "ml-1.5 rounded-full px-1.5 font-mono text-micro tabular-nums",
          runResult.passed === runResult.total && runResult.total > 0
            ? "bg-success-soft text-success-fg"
            : "bg-danger-soft text-danger-fg",
        )}
      >
        {runResult.passed}/{runResult.total}
      </span>
    ) : runResult ? (
      <span className="ml-1.5 inline-block size-1.5 rounded-full bg-danger" aria-label="compile error" />
    ) : null;

  return (
    <section
      ref={sectionRef}
      aria-label="Console"
      className={cn(
        "relative flex shrink-0 flex-col border-t border-line bg-surface",
        !dragging && "transition-[height] duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)]",
      )}
      style={{ height: open ? height : HEADER_H }}
    >
      {open && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize console"
          aria-valuenow={height}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onKeyDown={onHandleKey}
          onDoubleClick={() => onOpenChange(false)}
          className="group absolute inset-x-0 -top-1.5 z-10 flex h-3 cursor-row-resize items-center justify-center outline-none"
        >
          <span
            className={cn(
              "h-1 w-10 rounded-full bg-line-strong opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100",
              dragging && "bg-accent opacity-100",
            )}
          />
        </div>
      )}
      <Tabs
        value={tab}
        onValueChange={(v) => {
          onTab(v as ConsoleTab);
          if (!open) onOpenChange(true);
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="flex h-11 shrink-0 items-center gap-1 pr-2 pl-3">
          <TabsList className="h-11 gap-0.5 border-0">
            <TabsTrigger value="results" className="h-11 py-0">
              Test results
              {summary}
            </TabsTrigger>
            <TabsTrigger value="custom" className="h-11 py-0">
              Custom input
            </TabsTrigger>
            {evaluation && (
              <TabsTrigger value="submission" className="h-11 py-0">
                Submission
                <span className="ml-1.5 inline-block size-1.5 rounded-full bg-accent" aria-hidden />
              </TabsTrigger>
            )}
          </TabsList>
          <button
            type="button"
            onClick={() => onOpenChange(!open)}
            aria-label={open ? "Collapse console" : "Expand console"}
            aria-expanded={open}
            className="ml-auto inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg"
          >
            <ChevronUp className={cn("size-4 transition-transform duration-300", open && "rotate-180")} />
          </button>
        </div>
        {open && (
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-line">
            <TabsContent value="results" className="h-full">
              <TestResults key={runKey} result={runResult} running={running} runnerUnavailable={runnerUnavailable} />
            </TabsContent>
            <TabsContent value="custom" className="h-full">
              <CustomInputPanel
                value={customInput}
                onChange={onCustomInput}
                result={customResult}
                running={running}
                onRun={onRunCustom}
                disabled={runnerUnavailable}
              />
            </TabsContent>
            {evaluation && (
              <TabsContent value="submission">
                <CodingEvaluationPanel evaluation={evaluation} practice={practice} footer={submitFooter} />
              </TabsContent>
            )}
          </div>
        )}
      </Tabs>
    </section>
  );
}

function CustomInputPanel({
  value,
  onChange,
  result,
  running,
  onRun,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  result: RunResult | null;
  running: boolean;
  onRun: () => void;
  disabled: boolean;
}) {
  const out = result?.tests[0];
  return (
    <div className="grid h-full min-h-0 gap-3 p-3 md:grid-cols-2">
      <div className="flex min-h-40 flex-col gap-2">
        <div className="flex items-center justify-between">
          <label htmlFor="pm-custom-input" className="text-caption font-medium text-fg-muted">
            Input
          </label>
          <Button size="sm" variant="secondary" onClick={onRun} loading={running} disabled={disabled}>
            {!running && <Play weight="fill" />}
            Run
          </Button>
        </div>
        <Textarea
          id="pm-custom-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          placeholder="Type input for your program…"
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              onRun();
            }
          }}
          className="min-h-0 flex-1 resize-none rounded-xl font-mono text-caption"
        />
      </div>
      <div className="flex min-h-40 min-w-0 flex-col gap-2">
        <span className="text-caption font-medium text-fg-muted">Output</span>
        <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-line bg-surface-2/50">
          {running && !result ? (
            <div className="flex flex-col gap-2 p-3">
              <div className="skeleton h-3.5 w-2/3 rounded-md" />
              <div className="skeleton h-3.5 w-1/2 rounded-md" />
            </div>
          ) : !result ? (
            <p className="p-3 text-caption text-fg-subtle">Output appears here.</p>
          ) : result.status === "compile_error" ? (
            <div className="p-2">
              <CompileError output={result.compileOutput ?? ""} />
            </div>
          ) : (
            <div className={cn("flex flex-col", running && "opacity-60")}>
              <pre className="px-3 py-2.5 font-mono text-caption leading-relaxed whitespace-pre text-fg">
                {out?.actual?.length ? out.actual : <span className="text-fg-subtle italic">(no output)</span>}
              </pre>
              {out?.stderr?.trim() && (
                <pre className="border-t border-line px-3 py-2.5 font-mono text-caption leading-relaxed whitespace-pre-wrap text-danger-fg">
                  {out.stderr.trim()}
                </pre>
              )}
              {result.status !== "ok" && (
                <p className="mt-auto border-t border-line px-3 py-1.5 text-caption text-danger-fg">
                  {RUN_STATUS_LABEL[result.status]}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
