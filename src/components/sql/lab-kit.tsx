"use client";
import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock3,
  Lightbulb,
  Lock,
  Sparkles,
  TriangleAlert,
  X,
} from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import type { FormatSource } from "@/lib/formats";
import type { Difficulty, RunResult, TestResult, TestStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Shared building blocks of the Labs pages (SQL, debugging & review, notebook). */

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { 1: "Warm-up", 2: "Easy", 3: "Medium", 4: "Hard", 5: "Expert" };

export function LabHeader({ eyebrow, title, description }: { eyebrow: string; title: string; description: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-3">
      <Link
        href="/labs"
        className="inline-flex w-fit items-center gap-1.5 rounded-full text-small font-medium text-fg-muted transition-colors hover:text-fg"
      >
        <ArrowLeft className="size-3.5" />
        Labs
      </Link>
      <div>
        <p className="text-caption font-semibold tracking-[0.08em] text-accent uppercase">{eyebrow}</p>
        <h1 className="mt-1.5 text-display-sm font-semibold tracking-[-0.035em] text-balance text-fg sm:text-display">{title}</h1>
        <p className="mt-2 max-w-2xl text-body-lg text-pretty text-fg-muted">{description}</p>
      </div>
    </header>
  );
}

export function DifficultyBadge({ difficulty }: { difficulty: Difficulty }) {
  return (
    <Badge tone="outline" className="gap-1.5">
      <span className="flex gap-0.5" aria-hidden>
        {[1, 2, 3, 4, 5].map((d) => (
          <span key={d} className={cn("size-1 rounded-full", d <= difficulty ? "bg-fg-muted" : "bg-line-strong")} />
        ))}
      </span>
      {DIFFICULTY_LABEL[difficulty]}
    </Badge>
  );
}

export function SourceBadge({ source }: { source: FormatSource }) {
  if (source !== "generated") return null;
  return (
    <Badge tone="accent">
      <Sparkles />
      New for you
    </Badge>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-line bg-surface shadow-soft", className)} {...props} />;
}

/** A card's title bar: label on the left, actions on the right. */
export function CardBar({ children, actions, className }: { children: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2", className)}>
      <div className="flex min-w-0 items-center gap-2 text-small font-medium text-fg">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ───────────────────────────── picker + generate ─────────────────────────────

export interface PickerItem {
  id: string;
  title: string;
  difficulty: Difficulty;
  source: FormatSource;
  detail?: string;
}

/** Choose a task, or ask for a new one written for you. */
export function TaskPicker({
  label,
  items,
  value,
  onChange,
  generate,
}: {
  label: string;
  items: PickerItem[];
  value: string | null;
  onChange: (id: string) => void;
  generate?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 sm:max-w-md">
        <Select
          aria-label={label}
          value={value ?? undefined}
          onValueChange={onChange}
          placeholder={label}
          options={items.map((it) => ({
            value: it.id,
            label: it.source === "generated" ? `${it.title} · new` : it.title,
            description: [DIFFICULTY_LABEL[it.difficulty], it.detail].filter(Boolean).join(" · "),
          }))}
        />
      </div>
      {generate}
    </div>
  );
}

/** "New for me" button + dialog with options; shows progress while the new task is written and checked. */
export function GenerateDialog({
  buttonLabel,
  title,
  description,
  busyText,
  children,
  onGenerate,
  disabled,
  disabledReason,
}: {
  buttonLabel: string;
  title: string;
  description: string;
  busyText: string;
  /** option controls */
  children?: React.ReactNode;
  onGenerate: () => Promise<string | null>;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    const err = await onGenerate();
    setBusy(false);
    if (err) setError(err);
    else setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
      <Button
        variant="secondary"
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={disabled ? disabledReason : undefined}
        className="w-full sm:w-auto"
      >
        <Sparkles />
        {buttonLabel}
      </Button>
      <DialogContent title={title} description={description} hideClose={busy}>
        <div className="flex flex-col gap-5">
          {children && <fieldset disabled={busy} className="flex flex-col gap-4 disabled:opacity-60">{children}</fieldset>}
          {busy && (
            <div className="flex items-center gap-3 rounded-xl bg-surface-2 px-4 py-3 text-small text-fg-muted" role="status">
              <Spinner className="size-4 text-accent" />
              {busyText}
            </div>
          )}
          {error && (
            <p className="rounded-xl bg-danger-soft px-4 py-3 text-small text-danger-fg" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button className="bg-accent-solid hover:bg-accent-solid-hover" onClick={run} loading={busy}>
              {busy ? "Preparing…" : "Create"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Labelled row of pill options (used inside GenerateDialog). */
export function OptionPills<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-small font-medium text-fg">{label}</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-8 cursor-pointer rounded-full border px-3 text-small font-medium transition-colors",
              o.value === value ? "border-accent bg-accent-soft text-accent" : "border-line-strong text-fg-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────────── hints ─────────────────────────────

export function HintReveal({ hints }: { hints: string[] }) {
  const [shown, setShown] = React.useState(0);
  if (hints.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {hints.slice(0, shown).map((h, i) => (
        <p key={i} className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-small text-fg">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-warning-fg" />
          <span>{h}</span>
        </p>
      ))}
      {shown < hints.length && (
        <button
          type="button"
          onClick={() => setShown((n) => n + 1)}
          className="inline-flex w-fit cursor-pointer items-center gap-1.5 text-small font-medium text-fg-muted hover:text-fg"
        >
          <Lightbulb className="size-4" />
          {shown === 0 ? "Show a hint" : "Another hint"}
        </button>
      )}
    </div>
  );
}

// ───────────────────────────── test results ─────────────────────────────

const STATUS: Record<TestStatus, { label: string; cls: string; icon: React.ReactNode }> = {
  passed: { label: "Passed", cls: "bg-success-soft text-success-fg", icon: <Check weight="bold" className="size-3" /> },
  failed: { label: "Wrong result", cls: "bg-danger-soft text-danger-fg", icon: <X weight="bold" className="size-3" /> },
  error: { label: "Error", cls: "bg-danger-soft text-danger-fg", icon: <TriangleAlert weight="bold" className="size-3" /> },
  timeout: { label: "Too slow", cls: "bg-warning-soft text-warning-fg", icon: <Clock3 weight="bold" className="size-3" /> },
};

export function StatusPill({ status }: { status: TestStatus }) {
  const m = STATUS[status];
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-micro font-medium whitespace-nowrap", m.cls)}>
      {m.icon}
      {m.label}
    </span>
  );
}

function Pane({ label, text, tone }: { label: string; text: string | undefined; tone?: "danger" }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface-2/50">
      <div className="border-b border-line px-3 py-1.5 text-micro font-medium tracking-wide text-fg-subtle uppercase">{label}</div>
      <pre className={cn("max-h-56 overflow-auto px-3 py-2 font-mono text-caption leading-relaxed whitespace-pre", tone === "danger" && "text-danger-fg")}>
        {text?.trim() ? text.replace(/\s+$/, "") : "(empty)"}
      </pre>
    </div>
  );
}

function TestRow({ test, label, expandable }: { test: TestResult; label: string; expandable: boolean }) {
  const [open, setOpen] = React.useState(false);
  const canOpen = expandable && !test.hidden;
  return (
    <li className="overflow-hidden rounded-xl border border-line bg-surface">
      <button
        type="button"
        disabled={!canOpen}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={canOpen ? open : undefined}
        className={cn("flex w-full items-center gap-3 px-3 py-2 text-left", canOpen ? "cursor-pointer hover:bg-surface-2/60" : "cursor-default")}
      >
        <StatusPill status={test.status} />
        <span className="min-w-0 flex-1 truncate text-small font-medium text-fg">{label}</span>
        <span className="font-mono text-micro text-fg-subtle tabular-nums">{Math.round(test.timeMs)} ms</span>
        {test.hidden ? (
          <Lock className="size-4 text-fg-subtle" aria-label="Details hidden" />
        ) : canOpen ? (
          <ChevronDown className={cn("size-4 text-fg-subtle transition-transform", open && "rotate-180")} aria-hidden />
        ) : null}
      </button>
      {open && canOpen && (
        <div className="grid gap-2 border-t border-line p-2.5">
          {test.input && <Pane label="Input" text={test.input} />}
          <div className="grid gap-2 md:grid-cols-2">
            <Pane label="Expected" text={test.expected} />
            <Pane label="Yours" text={test.actual} tone={test.status === "passed" ? undefined : "danger"} />
          </div>
          {test.stderr?.trim() && <Pane label="Messages" text={test.stderr} tone="danger" />}
        </div>
      )}
    </li>
  );
}

/** Pass count + one row per test (hidden tests show status only). */
export function TestList({
  result,
  labelFor,
  expandable = true,
}: {
  result: RunResult;
  labelFor: (t: TestResult) => string;
  expandable?: boolean;
}) {
  if (result.status === "compile_error" || result.status === "internal_error") {
    return (
      <div className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3" role="alert">
        <p className="flex items-center gap-2 text-small font-medium text-danger-fg">
          <TriangleAlert className="size-4" />
          {result.status === "compile_error" ? "It didn't run" : "Something went wrong running it"}
        </p>
        {result.compileOutput && (
          <pre className="mt-2 max-h-56 overflow-auto font-mono text-caption leading-relaxed whitespace-pre-wrap text-fg">{result.compileOutput.trim()}</pre>
        )}
      </div>
    );
  }
  const all = result.total > 0 && result.passed === result.total;
  return (
    <div className="flex flex-col gap-2">
      <p className={cn("text-body font-semibold tracking-[-0.01em]", all ? "text-success-fg" : "text-fg")} role="status">
        {result.passed} of {result.total} check{result.total === 1 ? "" : "s"} passed
      </p>
      <ul className="flex flex-col gap-1.5">
        {result.tests.map((t) => (
          <TestRow key={t.index} test={t} label={labelFor(t)} expandable={expandable} />
        ))}
      </ul>
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl bg-danger-soft px-4 py-3 text-small text-danger-fg" role="alert">
      {children}
    </p>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line-strong bg-surface px-1 font-mono text-micro text-fg-muted">
      {children}
    </kbd>
  );
}

// ───────────────────────────── client storage (per-viewer convenience only) ─────────────────────────────

export function loadDraft(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveDraft(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value.slice(0, 120_000));
  } catch {
    /* storage unavailable */
  }
}

// ───────────────────────────── fetch ─────────────────────────────

/** JSON fetch for the Labs routes; throws Error(message) with the server's `{ error }` text. */
export async function labApi<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : "";
    throw new Error(msg || (res.status === 429 ? "Please wait a moment and try again." : "Something went wrong. Please try again."));
  }
  return data as T;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong. Please try again.";
}
