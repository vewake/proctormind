"use client";
import * as React from "react";
import { Check, ChevronDown, Clock3, Lock, TriangleAlert, X } from "@/components/icons";
import type { RunResult, TestResult, TestStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const STATUS_META: Record<TestStatus, { label: string; cls: string; icon: React.ReactNode }> = {
  passed: { label: "Passed", cls: "bg-success-soft text-success-fg", icon: <Check weight="bold" className="size-3" /> },
  failed: { label: "Wrong answer", cls: "bg-danger-soft text-danger-fg", icon: <X weight="bold" className="size-3" /> },
  error: { label: "Runtime error", cls: "bg-danger-soft text-danger-fg", icon: <TriangleAlert weight="bold" className="size-3" /> },
  timeout: { label: "Time limit", cls: "bg-warning-soft text-warning-fg", icon: <Clock3 weight="bold" className="size-3" /> },
};

export function StatusPill({ status, className }: { status: TestStatus; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full px-2 text-micro font-medium whitespace-nowrap",
        m.cls,
        className,
      )}
    >
      {m.icon}
      {m.label}
    </span>
  );
}

export const RUN_STATUS_LABEL: Record<RunResult["status"], string> = {
  ok: "All sample tests passed",
  wrong_answer: "Some tests failed",
  compile_error: "Compilation failed",
  runtime_error: "Runtime error",
  timeout: "Time limit exceeded",
  internal_error: "Something went wrong running your code",
};

export function CompileError({ output, title = "Compilation failed" }: { output: string; title?: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-danger/25 bg-danger-soft">
      <div className="flex items-center gap-2 px-3.5 py-2 text-small font-medium text-danger-fg">
        <TriangleAlert className="size-4" />
        {title}
      </div>
      <pre className="max-h-64 overflow-auto border-t border-danger/15 bg-surface/60 px-3.5 py-3 font-mono text-caption leading-relaxed whitespace-pre text-fg dark:bg-surface/30">
        {output.trim() || "No compiler output."}
      </pre>
    </div>
  );
}

/** Line-level diff emphasis: lines that differ from `other` are tinted. */
function DiffLines({
  text,
  other,
  tone,
  emptyLabel,
}: {
  text: string | undefined;
  other: string | undefined;
  tone: "success" | "danger" | "none";
  emptyLabel: string;
}) {
  const lines = (text ?? "").replace(/\s+$/, "").split("\n");
  const otherLines = (other ?? "").replace(/\s+$/, "").split("\n");
  if (!text || !text.trim()) {
    return <p className="px-3 py-2 font-mono text-caption text-fg-subtle italic">{emptyLabel}</p>;
  }
  return (
    <div className="py-1.5 font-mono text-caption leading-[1.6]">
      {lines.map((l, i) => {
        const differs = tone !== "none" && (otherLines[i] ?? "").trimEnd() !== l.trimEnd();
        return (
          <div
            key={i}
            className={cn(
              "px-3 whitespace-pre",
              differs && tone === "success" && "bg-success-soft",
              differs && tone === "danger" && "bg-danger-soft text-danger-fg",
            )}
          >
            {l || " "}
          </div>
        );
      })}
    </div>
  );
}

function IoPane({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 overflow-hidden rounded-lg border border-line bg-surface-2/50", className)}>
      <div className="border-b border-line px-3 py-1.5 text-micro font-medium tracking-wide text-fg-subtle uppercase">
        {label}
      </div>
      <div className="max-h-48 overflow-auto">{children}</div>
    </div>
  );
}

export function TestRow({ test, defaultOpen }: { test: TestResult; defaultOpen?: boolean }) {
  const [open, setOpen] = React.useState(Boolean(defaultOpen));
  const hidden = test.hidden;
  const failed = test.status !== "passed";
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-surface", failed ? "border-line-strong" : "border-line")}>
      <button
        type="button"
        onClick={() => !hidden && setOpen((o) => !o)}
        aria-expanded={hidden ? undefined : open}
        disabled={hidden}
        className={cn(
          "flex w-full items-center gap-3 px-3 py-2 text-left",
          hidden ? "cursor-default" : "cursor-pointer hover:bg-surface-2/60",
        )}
      >
        <StatusPill status={test.status} />
        <span className="text-small font-medium">
          {hidden ? "Hidden test" : "Test"} {test.index + 1}
        </span>
        {hidden ? (
          <Lock className="ml-auto size-4 text-fg-subtle" aria-label="Input hidden" />
        ) : (
          <ChevronDown
            className={cn("ml-auto size-4 text-fg-subtle transition-transform", open && "rotate-180")}
            aria-hidden
          />
        )}
      </button>
      {open && !hidden && (
        <div className="grid gap-2 border-t border-line p-2.5">
          <IoPane label="Input">
            <DiffLines text={test.input} other={test.input} tone="none" emptyLabel="(empty)" />
          </IoPane>
          <div className="grid gap-2 md:grid-cols-2">
            <IoPane label="Expected">
              <DiffLines text={test.expected} other={test.actual} tone={failed ? "success" : "none"} emptyLabel="(empty)" />
            </IoPane>
            <IoPane label="Your output">
              <DiffLines text={test.actual} other={test.expected} tone={failed ? "danger" : "none"} emptyLabel="(no output)" />
            </IoPane>
          </div>
          {test.stderr?.trim() && (
            <IoPane label="stderr" className="border-danger/20">
              <pre className="px-3 py-2 font-mono text-caption leading-relaxed whitespace-pre-wrap text-danger-fg">
                {test.stderr.trim()}
              </pre>
            </IoPane>
          )}
          <p className="px-0.5 font-mono text-micro text-fg-subtle tabular-nums">{Math.round(test.timeMs)} ms</p>
        </div>
      )}
    </div>
  );
}

export function TestResults({
  result,
  running,
  runnerUnavailable,
}: {
  result: RunResult | null;
  running: boolean;
  runnerUnavailable: boolean;
}) {
  if (running && !result) {
    return (
      <div className="flex flex-col gap-2 p-3" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-10 rounded-xl" />
        ))}
      </div>
    );
  }
  if (!result) {
    return (
      <div className="grid h-full place-items-center px-6 py-8 text-center">
        <p className="text-small text-fg-subtle">
          {runnerUnavailable
            ? "Running code isn't available right now. You can still write and explain your solution."
            : "Run your code to check it against the sample tests."}
        </p>
      </div>
    );
  }

  const firstFail = result.tests.findIndex((t) => t.status !== "passed" && !t.hidden);
  const allPassed = result.total > 0 && result.passed === result.total;
  return (
    <div className={cn("flex flex-col gap-2 p-3 transition-opacity", running && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-0.5 pb-1">
        <span
          className={cn(
            "text-body font-semibold tracking-[-0.01em]",
            allPassed ? "text-success-fg" : result.status === "compile_error" ? "text-danger-fg" : "text-fg",
          )}
        >
          {allPassed ? RUN_STATUS_LABEL.ok : RUN_STATUS_LABEL[result.status]}
        </span>
        {result.status !== "compile_error" && result.total > 0 && (
          <span className="text-caption text-fg-muted tabular-nums">
            {result.passed}/{result.total} passed
          </span>
        )}
      </div>
      {result.status === "compile_error" ? (
        <CompileError output={result.compileOutput ?? ""} />
      ) : (
        result.tests.map((t, i) => <TestRow key={`${t.index}-${t.hidden}`} test={t} defaultOpen={i === firstFail} />)
      )}
    </div>
  );
}
