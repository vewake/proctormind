"use client";
import * as React from "react";
import { ArrowDown, Check, CircleCheck, Copy, Eye, FileText, Play, RotateCcw } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import {
  parseCsv,
  type NotebookAnswer,
  type NotebookCheckResponse,
  type NotebookRunResponse,
  type NotebookTaskSummary,
  type PublicNotebookCell,
  type PublicNotebookTask,
} from "@/lib/formats";
import type { Difficulty } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LabEditor } from "../sql/lab-editor";
import { DifficultyBadge, ErrorNote, GenerateDialog, OptionPills, SourceBadge, TaskPicker, errorText, labApi } from "../sql/lab-kit";

/**
 * A notebook-like page: the dataset on top, a scratch code cell that runs Python on it, then one cell per
 * question — each checked on its own, with the answer and explanation once it's right (or revealed).
 */

const PREVIEW_ROWS = 25;

const STARTER_CODE = `import csv, statistics, sys

rows = list(csv.DictReader(sys.stdin))  # the dataset, one dict per row
print(len(rows), "rows")
print(rows[0])
`;

/** Left gutter like a notebook's execution count. */
function Gutter({ label, state }: { label: string; state?: "done" | "revealed" | null }) {
  return (
    <div className="hidden w-12 shrink-0 pt-3.5 text-right font-mono text-caption select-none sm:block" aria-hidden>
      {state === "done" ? (
        <CircleCheck weight="fill" className="ml-auto size-4 text-success-fg" />
      ) : state === "revealed" ? (
        <Eye className="ml-auto size-4 text-fg-subtle" />
      ) : (
        <span className="text-fg-subtle">{label}</span>
      )}
    </div>
  );
}

function CellShell({ gutter, state, children, className }: { gutter: string; state?: "done" | "revealed" | null; children: React.ReactNode; className?: string }) {
  return (
    <div className="flex gap-3">
      <Gutter label={gutter} state={state} />
      <div
        className={cn(
          "min-w-0 flex-1 rounded-2xl border bg-surface shadow-soft transition-colors",
          state === "done" ? "border-success/30" : "border-line",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

// ───────────────────────────── dataset ─────────────────────────────

function DatasetCell({ task }: { task: PublicNotebookTask }) {
  const { columns, rows } = React.useMemo(() => parseCsv(task.dataset.csv), [task.dataset.csv]);
  const [all, setAll] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const numeric = React.useMemo(
    () => columns.map((_, i) => rows.every((r) => r[i] === "" || Number.isFinite(Number(r[i])))),
    [columns, rows],
  );
  const shown = all ? rows : rows.slice(0, PREVIEW_ROWS);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(task.dataset.csv);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([task.dataset.csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = task.dataset.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <CellShell gutter="data">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <FileText className="size-4 text-fg-subtle" />
        <span className="font-mono text-small font-semibold text-fg">{task.dataset.name}</span>
        <span className="text-caption text-fg-subtle">
          {rows.length} rows · {columns.length} columns
        </span>
        <span className="ml-auto flex gap-1">
          <Button variant="ghost" size="sm" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button variant="ghost" size="sm" onClick={download}>
            <ArrowDown />
            Download
          </Button>
        </span>
      </div>
      <div className="px-4 pt-3">
        <Markdown className="text-small text-fg-muted">{task.dataset.description}</Markdown>
      </div>
      <div className="p-3">
        <div className={cn("overflow-auto rounded-xl border border-line", all ? "max-h-[32rem]" : "max-h-96")}>
          <table className="w-full border-collapse font-mono text-caption" aria-label={`${task.dataset.name} rows`}>
            <thead className="sticky top-0 z-10 bg-surface-2">
              <tr>
                <th scope="col" className="border-b border-line px-2.5 py-2 text-right font-normal text-fg-subtle">
                  #
                </th>
                {columns.map((c, i) => (
                  <th
                    key={c}
                    scope="col"
                    className={cn("border-b border-line px-3 py-2 font-semibold whitespace-nowrap text-fg", numeric[i] ? "text-right" : "text-left")}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={i} className={cn("border-b border-line last:border-b-0", i % 2 === 1 && "bg-surface-2/40")}>
                  <td className="px-2.5 py-1 text-right text-fg-subtle tabular-nums">{i}</td>
                  {r.map((v, j) => (
                    <td key={j} className={cn("px-3 py-1 whitespace-nowrap text-fg", numeric[j] && "text-right tabular-nums")}>
                      {v === "" ? <span className="text-fg-subtle italic">empty</span> : v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > PREVIEW_ROWS && (
          <button
            type="button"
            onClick={() => setAll((a) => !a)}
            className="mt-2 cursor-pointer px-1 text-small font-medium text-accent hover:underline"
          >
            {all ? `Show the first ${PREVIEW_ROWS} rows` : `Show all ${rows.length} rows`}
          </button>
        )}
      </div>
    </CellShell>
  );
}

// ───────────────────────────── scratch code ─────────────────────────────

function CodeCell({ taskId, runnerAvailable }: { taskId: string; runnerAvailable: boolean }) {
  const [code, setCode] = React.useState(STARTER_CODE);
  const [count, setCount] = React.useState(0);
  const [running, setRunning] = React.useState(false);
  const [out, setOut] = React.useState<NotebookRunResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const run = async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await labApi<NotebookRunResponse>("/api/labs/notebook/run", { id: taskId, code });
      setOut(res);
      setCount((c) => c + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRunning(false);
    }
  };

  const failed = out && out.status !== "ok";
  return (
    <CellShell gutter={running ? "[*]" : `[${count || " "}]`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <span className="text-small font-medium text-fg">Scratch code</span>
        <span className="text-caption text-fg-subtle">Python · the dataset arrives on standard input</span>
        <span className="ml-auto flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => setCode(STARTER_CODE)} aria-label="Reset the code" title="Start over">
            <RotateCcw />
          </Button>
          <Button variant="secondary" size="sm" onClick={run} loading={running} disabled={!runnerAvailable}>
            <Play />
            Run
          </Button>
        </span>
      </div>
      <div className="h-52">
        <LabEditor path={`labs-notebook-${taskId}.py`} language="python" value={code} onChange={setCode} onRun={run} onSubmit={run} ariaLabel="Scratch Python code" />
      </div>
      {(out || error || !runnerAvailable) && (
        <div className="border-t border-line px-4 py-3" aria-live="polite">
          {!runnerAvailable && <p className="text-small text-fg-subtle">Running code isn&apos;t available right now.</p>}
          {error && <p className="text-small text-danger-fg">{error}</p>}
          {out && (
            <pre className={cn("max-h-72 overflow-auto font-mono text-caption leading-relaxed whitespace-pre-wrap", failed ? "text-danger-fg" : "text-fg")}>
              {[out.stdout, out.status === "timeout" ? "Stopped: it took too long." : out.stderr].filter((x) => x.trim()).join("\n").trim() ||
                "(no output — use print())"}
            </pre>
          )}
        </div>
      )}
    </CellShell>
  );
}

// ───────────────────────────── questions ─────────────────────────────

interface CellState {
  draft: string;
  choice: number | null;
  result: NotebookCheckResponse | null;
  attempts: number;
  checking: boolean;
  error: string | null;
}

const EMPTY: CellState = { draft: "", choice: null, result: null, attempts: 0, checking: false, error: null };

function QuestionCell({
  n,
  cell,
  state,
  onChange,
  onCheck,
}: {
  n: number;
  cell: PublicNotebookCell;
  state: CellState;
  onChange: (patch: Partial<CellState>) => void;
  onCheck: (reveal: boolean) => void;
}) {
  const r = state.result;
  const done = Boolean(r?.correct);
  const revealed = Boolean(r?.reveal) && !done;
  const locked = done || revealed;
  const inputId = `nb-${cell.id}`;
  const canCheck =
    !locked &&
    !state.checking &&
    (cell.kind === "compute" ? state.draft.trim() !== "" && Number.isFinite(Number(state.draft)) : cell.kind === "choice" ? state.choice !== null : state.draft.trim().length > 0);

  return (
    <CellShell gutter={`[${n}]`} state={done ? "done" : revealed ? "revealed" : null}>
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex items-start gap-2">
          <span className="mt-0.5 font-mono text-caption text-fg-subtle sm:hidden">{n}.</span>
          <Markdown className="text-body">{cell.prompt}</Markdown>
        </div>

        {cell.kind === "compute" && (
          <div className="flex items-center gap-2">
            <label htmlFor={inputId} className="sr-only">
              Your answer
            </label>
            <input
              id={inputId}
              inputMode="decimal"
              autoComplete="off"
              value={state.draft}
              disabled={locked}
              onChange={(e) => onChange({ draft: e.target.value.replace(",", ".") })}
              onKeyDown={(e) => e.key === "Enter" && canCheck && onCheck(false)}
              placeholder="Your answer"
              className="h-10 w-40 rounded-xl border border-line-strong bg-surface px-3.5 font-mono text-body text-fg tabular-nums outline-none placeholder:font-sans placeholder:text-fg-subtle focus:border-accent focus:ring-4 focus:ring-accent-soft disabled:opacity-70"
            />
            {cell.unit && <span className="text-small text-fg-muted">{cell.unit}</span>}
          </div>
        )}

        {cell.kind === "choice" && (
          <div role="radiogroup" aria-label="Options" className="flex flex-col gap-2">
            {cell.options.map((o, i) => {
              const picked = state.choice === i;
              return (
                <button
                  key={i}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  disabled={locked}
                  onClick={() => onChange({ choice: i })}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left text-body transition-colors disabled:cursor-default",
                    picked ? "border-accent bg-accent-soft text-fg" : "border-line text-fg hover:bg-surface-2",
                  )}
                >
                  <span
                    className={cn(
                      "mt-1 grid size-4 shrink-0 place-items-center rounded-full border",
                      picked ? "border-accent bg-accent" : "border-line-strong",
                    )}
                    aria-hidden
                  >
                    {picked && <span className="size-1.5 rounded-full bg-white" />}
                  </span>
                  {o}
                </button>
              );
            })}
          </div>
        )}

        {cell.kind === "short" && (
          <div>
            <label htmlFor={inputId} className="sr-only">
              Your answer
            </label>
            <textarea
              id={inputId}
              value={state.draft}
              disabled={locked}
              maxLength={3000}
              rows={4}
              onChange={(e) => onChange({ draft: e.target.value })}
              placeholder="A few sentences is plenty."
              className="w-full resize-y rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-body text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-4 focus:ring-accent-soft disabled:opacity-70"
            />
          </div>
        )}

        {!locked && (
          <div className="flex flex-wrap items-center gap-3">
            <Button className="bg-accent-solid hover:bg-accent-solid-hover" size="sm" onClick={() => onCheck(false)} loading={state.checking} disabled={!canCheck}>
              <Check />
              Check
            </Button>
            {state.attempts > 0 && (
              <button type="button" onClick={() => onCheck(true)} className="cursor-pointer text-small font-medium text-fg-muted hover:text-fg">
                Show answer
              </button>
            )}
          </div>
        )}

        {state.error && <p className="text-small text-danger-fg">{state.error}</p>}

        {r && !r.reveal && (
          <div className={cn("rounded-xl px-3.5 py-2.5 text-small", r.score > 0 ? "bg-warning-soft text-fg" : "bg-danger-soft text-fg")} role="status">
            <p>{r.feedback}</p>
            {r.missed && r.missed.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {r.covered?.map((p) => (
                  <li key={p} className="flex gap-2 text-success-fg">
                    <Check className="mt-0.5 size-3.5 shrink-0" /> {p}
                  </li>
                ))}
                {r.missed.map((p) => (
                  <li key={p} className="flex gap-2 text-fg-muted">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-fg-subtle" /> Not yet: {p}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {r?.reveal && (
          <div className={cn("rounded-xl border px-4 py-3", done ? "border-success/25 bg-success-soft" : "border-line bg-surface-2/60")} role="status">
            <p className={cn("text-small font-semibold", done ? "text-success-fg" : "text-fg")}>
              {done ? (r.score < 1 ? "Good answer" : "Correct") : "Answer"}
              {cell.kind !== "short" && <span className="font-mono font-normal text-fg"> · {r.reveal.answer}</span>}
            </p>
            {cell.kind === "short" && <p className="mt-1.5 text-small text-fg">{r.reveal.answer}</p>}
            <Markdown className="mt-1.5 text-small text-fg-muted">{r.reveal.explanation}</Markdown>
          </div>
        )}
      </div>
    </CellShell>
  );
}

// ───────────────────────────── the lab ─────────────────────────────

export function NotebookLab({
  tasks: initialTasks,
  initial,
  runnerAvailable,
  canGenerate,
}: {
  tasks: NotebookTaskSummary[];
  initial: PublicNotebookTask | null;
  runnerAvailable: boolean;
  canGenerate: boolean;
}) {
  const [tasks, setTasks] = React.useState(initialTasks);
  const [task, setTask] = React.useState<PublicNotebookTask | null>(initial);
  const [cells, setCells] = React.useState<Record<string, CellState>>({});
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [genDifficulty, setGenDifficulty] = React.useState<Difficulty>(3);

  const select = async (id: string) => {
    if (id === task?.id) return;
    setLoading(true);
    setError(null);
    try {
      const { task: t } = await labApi<{ task: PublicNotebookTask }>(`/api/labs/notebook?id=${encodeURIComponent(id)}`);
      setTask(t);
      setCells({});
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const patch = (id: string, p: Partial<CellState>) => setCells((cs) => ({ ...cs, [id]: { ...EMPTY, ...cs[id], ...p } }));

  const check = async (cell: PublicNotebookCell, reveal: boolean) => {
    if (!task) return;
    const s = cells[cell.id] ?? EMPTY;
    const answer: NotebookAnswer | undefined = reveal
      ? undefined
      : cell.kind === "compute"
        ? { kind: "compute", value: Number(s.draft) }
        : cell.kind === "choice"
          ? { kind: "choice", index: s.choice ?? 0 }
          : { kind: "short", text: s.draft };
    patch(cell.id, { checking: true, error: null });
    try {
      const res = await labApi<NotebookCheckResponse>("/api/labs/notebook/check", { id: task.id, cellId: cell.id, answer, reveal });
      patch(cell.id, { checking: false, result: res, attempts: s.attempts + (reveal ? 0 : 1) });
    } catch (err) {
      patch(cell.id, { checking: false, error: errorText(err) });
    }
  };

  const generate = async (): Promise<string | null> => {
    try {
      const { task: s } = await labApi<{ task: NotebookTaskSummary }>("/api/labs/notebook/generate", { difficulty: genDifficulty });
      setTasks((ts) => [s, ...ts.filter((x) => x.id !== s.id)]);
      await select(s.id);
      return null;
    } catch (err) {
      return errorText(err);
    }
  };

  const done = task ? task.cells.filter((c) => cells[c.id]?.result?.correct).length : 0;
  const answered = task ? task.cells.filter((c) => cells[c.id]?.result?.reveal).length : 0;

  return (
    <div className="flex flex-col gap-6">
      <TaskPicker
        label="Choose a notebook"
        items={tasks.map((t) => ({ ...t, detail: `${t.cellCount} questions` }))}
        value={task?.id ?? null}
        onChange={select}
        generate={
          <GenerateDialog
            buttonLabel="New notebook for me"
            title="A new notebook"
            description="A fresh dataset and questions for your role. Every numeric answer is computed from the data before you see it."
            busyText="Building the dataset and checking every answer… usually under a minute."
            onGenerate={generate}
            disabled={!canGenerate}
            disabledReason="New notebooks aren't available right now."
          >
            <OptionPills
              label="Level"
              value={genDifficulty}
              onChange={setGenDifficulty}
              options={[
                { value: 2, label: "Easy" },
                { value: 3, label: "Medium" },
                { value: 4, label: "Hard" },
              ]}
            />
          </GenerateDialog>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      {task && (
        <div key={task.id} className={cn("flex flex-col gap-4", loading && "pointer-events-none opacity-60")}>
          <div className="flex gap-3">
            <div className="hidden w-12 shrink-0 sm:block" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <DifficultyBadge difficulty={task.difficulty} />
                <SourceBadge source={task.source} />
                {task.topics.map((t) => (
                  <Badge key={t} tone="neutral">
                    {t}
                  </Badge>
                ))}
              </div>
              <h2 className="mt-3 text-title font-semibold tracking-[-0.025em] text-fg">{task.title}</h2>
              <Markdown className="mt-2 text-body-lg text-fg-muted">{task.intro}</Markdown>
              <div className="mt-4 flex items-center gap-3">
                <div className="h-1.5 w-40 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                  <div className="h-full rounded-full bg-success transition-[width] duration-500" style={{ width: `${(100 * done) / Math.max(1, task.cells.length)}%` }} />
                </div>
                <span className="text-small text-fg-muted" role="status">
                  {done} of {task.cells.length} correct
                  {answered > done ? ` · ${answered - done} shown` : ""}
                </span>
              </div>
            </div>
          </div>

          <DatasetCell task={task} />
          <CodeCell taskId={task.id} runnerAvailable={runnerAvailable} />
          {task.cells.map((c, i) => (
            <QuestionCell
              key={c.id}
              n={i + 1}
              cell={c}
              state={cells[c.id] ?? EMPTY}
              onChange={(p) => patch(c.id, p)}
              onCheck={(reveal) => void check(c, reveal)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
