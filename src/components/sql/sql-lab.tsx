"use client";
import * as React from "react";
import { Check, ChevronDown, Database, Info, PaperPlaneRight, Play, RotateCcw, TriangleAlert, X } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { Segmented } from "@/components/ui/segmented";
import {
  SQL_FOCUS,
  SQL_FOCUS_IDS,
  sqlRowKey,
  type PublicSqlProblem,
  type RunMode,
  type SqlCell,
  type SqlFocus,
  type SqlProblemSummary,
  type SqlResultSet,
  type SqlRunResponse,
  type SqlTablePreview,
} from "@/lib/formats";
import type { Difficulty } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LabEditor } from "./lab-editor";
import {
  Card,
  CardBar,
  DifficultyBadge,
  ErrorNote,
  GenerateDialog,
  HintReveal,
  Kbd,
  OptionPills,
  SourceBadge,
  TaskPicker,
  TestList,
  errorText,
  labApi,
  loadDraft,
  saveDraft,
} from "./lab-kit";

export interface SqlLabProps {
  problems: SqlProblemSummary[];
  initial: PublicSqlProblem | null;
  runnerAvailable: boolean;
  canGenerate: boolean;
}

const draftKey = (id: string) => `pm-labs:sql:${id}`;

function starterQuery(p: PublicSqlProblem): string {
  const first = p.tables[0]?.name ?? "table_name";
  return `-- Return: ${p.expectedColumns.join(", ") || "see the question"}\nSELECT *\nFROM ${first};\n`;
}

// ───────────────────────────── result grid ─────────────────────────────

type Mark = "ok" | "diff" | "extra" | "missing";

/** Which rows of each side have no counterpart on the other (positionally when order matters). */
function diffRows(expected: SqlResultSet, actual: SqlResultSet, orderMatters: boolean): { exp: Mark[]; act: Mark[] } {
  const ek = expected.rows.map(sqlRowKey);
  const ak = actual.rows.map(sqlRowKey);
  if (orderMatters) {
    return {
      exp: ek.map((k, i) => (i >= ak.length ? "missing" : k === ak[i] ? "ok" : "diff")),
      act: ak.map((k, i) => (i >= ek.length ? "extra" : k === ek[i] ? "ok" : "diff")),
    };
  }
  const pool = new Map<string, number>();
  for (const k of ek) pool.set(k, (pool.get(k) ?? 0) + 1);
  const act: Mark[] = ak.map((k) => {
    const n = pool.get(k) ?? 0;
    if (n > 0) {
      pool.set(k, n - 1);
      return "ok";
    }
    return "extra";
  });
  const back = new Map<string, number>();
  for (const k of ak) back.set(k, (back.get(k) ?? 0) + 1);
  const exp: Mark[] = ek.map((k) => {
    const n = back.get(k) ?? 0;
    if (n > 0) {
      back.set(k, n - 1);
      return "ok";
    }
    return "missing";
  });
  return { exp, act };
}

function CellValue({ v }: { v: SqlCell }) {
  if (v === null) return <span className="text-fg-subtle italic">NULL</span>;
  return <>{String(v)}</>;
}

export function ResultGrid({
  columns,
  rows,
  marks,
  maxHeight = "max-h-80",
  label,
}: {
  columns: string[];
  rows: SqlCell[][];
  marks?: Mark[];
  maxHeight?: string;
  label: string;
}) {
  if (columns.length === 0) return <p className="px-3 py-4 text-small text-fg-subtle">No columns.</p>;
  return (
    <div className={cn("overflow-auto rounded-xl border border-line", maxHeight)}>
      <table className="w-full border-collapse text-left font-mono text-caption" aria-label={label}>
        <thead className="sticky top-0 z-10 bg-surface-2">
          <tr>
            {columns.map((c, i) => (
              <th key={i} scope="col" className="border-b border-line px-3 py-2 font-semibold whitespace-nowrap text-fg">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-3 font-sans text-small text-fg-subtle">
                No rows
              </td>
            </tr>
          )}
          {rows.map((r, i) => {
            const m = marks?.[i];
            return (
              <tr
                key={i}
                className={cn(
                  "border-b border-line last:border-b-0",
                  m === "extra" || m === "diff" ? "bg-danger-soft" : m === "missing" ? "bg-success-soft" : i % 2 === 1 && "bg-surface-2/40",
                )}
              >
                {r.map((v, j) => (
                  <td key={j} className={cn("px-3 py-1.5 whitespace-nowrap text-fg", typeof v === "number" && "text-right tabular-nums")}>
                    <CellValue v={v} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ───────────────────────────── schema browser ─────────────────────────────

function TableCard({ table, defaultOpen }: { table: SqlTablePreview; defaultOpen: boolean }) {
  const [rowsOpen, setRowsOpen] = React.useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="flex items-center gap-2 bg-surface-2/60 px-3 py-2">
        <Database className="size-4 text-fg-subtle" />
        <span className="font-mono text-small font-semibold text-fg">{table.name}</span>
        <span className="text-caption text-fg-subtle">
          {table.rowCount} row{table.rowCount === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="divide-y divide-line">
        {table.columns.map((c) => (
          <li key={c.name} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5">
            <span className="font-mono text-caption font-medium text-fg">{c.name}</span>
            <span className="font-mono text-micro text-fg-subtle uppercase">{c.type || "any"}</span>
            {c.pk && <Badge tone="neutral" className="text-micro">key</Badge>}
            {c.references && (
              <span className="font-mono text-micro text-accent" title={`References ${c.references}`}>
                → {c.references}
              </span>
            )}
            {!c.pk && !c.notNull && <span className="text-micro text-fg-subtle">can be NULL</span>}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => setRowsOpen((o) => !o)}
        aria-expanded={rowsOpen}
        className="flex w-full cursor-pointer items-center justify-between border-t border-line px-3 py-2 text-caption font-medium text-fg-muted hover:bg-surface-2/60 hover:text-fg"
      >
        {rowsOpen ? "Hide sample rows" : "Show sample rows"}
        <ChevronDown className={cn("size-4 transition-transform", rowsOpen && "rotate-180")} />
      </button>
      {rowsOpen && (
        <div className="border-t border-line p-2">
          <ResultGrid columns={table.columns.map((c) => c.name)} rows={table.rows} maxHeight="max-h-64" label={`${table.name} sample rows`} />
          {table.rowCount > table.rows.length && (
            <p className="px-1 pt-1.5 text-micro text-fg-subtle">Showing the first {table.rows.length} rows.</p>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── the lab ─────────────────────────────

export function SqlLab({ problems: initialProblems, initial, runnerAvailable, canGenerate }: SqlLabProps) {
  const [problems, setProblems] = React.useState(initialProblems);
  const [problem, setProblem] = React.useState<PublicSqlProblem | null>(initial);
  const [loading, setLoading] = React.useState(false);
  // the editor only renders on the client, so reading a saved draft here can't cause a hydration mismatch
  const [query, setQuery] = React.useState(() => (initial ? (loadDraft(draftKey(initial.id)) ?? starterQuery(initial)) : ""));
  const [running, setRunning] = React.useState<RunMode | null>(null);
  const [response, setResponse] = React.useState<SqlRunResponse | null>(null);
  const [lastMode, setLastMode] = React.useState<RunMode>("run");
  const [tab, setTab] = React.useState<"result" | "checks">("result");
  const [error, setError] = React.useState<string | null>(null);
  const [genDifficulty, setGenDifficulty] = React.useState<Difficulty>(3);
  const [genFocus, setGenFocus] = React.useState<SqlFocus | "any">("any");

  const select = async (id: string) => {
    if (id === problem?.id) return;
    setLoading(true);
    setError(null);
    setResponse(null);
    try {
      const { problem: p } = await labApi<{ problem: PublicSqlProblem }>(`/api/labs/sql?id=${encodeURIComponent(id)}`);
      setProblem(p);
      setQuery(loadDraft(draftKey(p.id)) ?? starterQuery(p));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const onQuery = (v: string) => {
    setQuery(v);
    if (problem) saveDraft(draftKey(problem.id), v);
  };

  const run = async (mode: RunMode) => {
    if (!problem || running) return;
    setRunning(mode);
    setError(null);
    try {
      const res = await labApi<SqlRunResponse>("/api/labs/sql/run", { id: problem.id, query, mode });
      setResponse(res);
      setLastMode(mode);
      setTab(mode === "submit" ? "checks" : "result");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRunning(null);
    }
  };

  const generate = async (): Promise<string | null> => {
    try {
      const { problem: s } = await labApi<{ problem: SqlProblemSummary }>("/api/labs/sql/generate", {
        difficulty: genDifficulty,
        ...(genFocus === "any" ? {} : { focus: genFocus }),
      });
      setProblems((ps) => [s, ...ps.filter((x) => x.id !== s.id)]);
      await select(s.id);
      return null;
    } catch (err) {
      return errorText(err);
    }
  };

  const sample = response?.sample ?? null;
  const diff = sample?.expected && sample.actual && problem ? diffRows(sample.expected, sample.actual, problem.orderMatters) : null;
  const sampleMatch = response?.result.tests[0]?.status === "passed";

  return (
    <div className="flex flex-col gap-6">
      {!runnerAvailable && (
        <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-4 py-3 text-small text-fg">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-fg" />
          Running queries isn&apos;t available right now. You can still read the problems and write your query.
        </p>
      )}

      <TaskPicker
        label="Choose a problem"
        items={problems.map((p) => ({ ...p, detail: p.topics.join(", ") }))}
        value={problem?.id ?? null}
        onChange={select}
        generate={
          <GenerateDialog
            buttonLabel="New problem for me"
            title="A new SQL problem"
            description="Written for your role and checked against real data before you see it."
            busyText="Writing the problem and checking it against several datasets… usually under a minute."
            onGenerate={generate}
            disabled={!canGenerate}
            disabledReason="New problems aren't available right now."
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
            <OptionPills
              label="Practise"
              value={genFocus}
              onChange={setGenFocus}
              options={[{ value: "any", label: "Anything" }, ...SQL_FOCUS_IDS.map((f) => ({ value: f, label: SQL_FOCUS[f].label }))]}
            />
          </GenerateDialog>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      {problem && (
        <div className={cn("grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]", loading && "pointer-events-none opacity-60")}>
          {/* ── question + schema ── */}
          <div className="flex min-w-0 flex-col gap-4">
            <Card className="p-5">
              <div className="flex flex-wrap items-center gap-2">
                <DifficultyBadge difficulty={problem.difficulty} />
                <SourceBadge source={problem.source} />
                {problem.topics.map((t) => (
                  <Badge key={t} tone="neutral">
                    {t}
                  </Badge>
                ))}
              </div>
              <h2 className="mt-3 text-title-sm font-semibold tracking-[-0.02em] text-fg">{problem.title}</h2>
              <Markdown className="mt-3 text-body">{problem.statement}</Markdown>
              <dl className="mt-4 grid gap-2 rounded-xl bg-surface-2/60 px-3.5 py-3 text-small">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-fg-muted">Return</dt>
                  <dd className="font-mono text-fg">{problem.expectedColumns.join(", ")}</dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-fg-muted">Row order</dt>
                  <dd className="text-fg">{problem.orderMatters ? "Checked — sort as asked" : "Not checked"}</dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-fg-muted">Submit checks</dt>
                  <dd className="text-fg">the sample data + {problem.hiddenDatasets} hidden datasets</dd>
                </div>
              </dl>
              <div className="mt-4">
                <HintReveal key={problem.id} hints={problem.hints} />
              </div>
            </Card>

            <section aria-labelledby="sql-tables" className="flex flex-col gap-2">
              <h3 id="sql-tables" className="px-1 text-small font-semibold text-fg">
                Tables
              </h3>
              {problem.tables.length === 0 ? (
                <pre className="overflow-auto rounded-xl border border-line bg-surface p-3 font-mono text-caption text-fg">{problem.schemaSql}</pre>
              ) : (
                problem.tables.map((t, i) => <TableCard key={`${problem.id}:${t.name}`} table={t} defaultOpen={i === 0} />)
              )}
            </section>
          </div>

          {/* ── editor + results ── */}
          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20">
            <Card className="overflow-hidden">
              <CardBar
                actions={
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onQuery(starterQuery(problem))}
                      aria-label="Reset the query"
                      title="Start over"
                    >
                      <RotateCcw />
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => run("run")} loading={running === "run"} disabled={!runnerAvailable || running !== null}>
                      <Play />
                      Run
                    </Button>
                    <Button
                      size="sm"
                      className="bg-accent-solid hover:bg-accent-solid-hover"
                      onClick={() => run("submit")}
                      loading={running === "submit"}
                      disabled={!runnerAvailable || running !== null}
                    >
                      <PaperPlaneRight />
                      Submit
                    </Button>
                  </>
                }
              >
                <span className="font-mono text-caption text-fg-muted">query.sql</span>
              </CardBar>
              <div className="h-64 sm:h-80">
                <LabEditor
                  path={`labs-sql-${problem.id}.sql`}
                  language="sql"
                  value={query}
                  onChange={onQuery}
                  onRun={() => void run("run")}
                  onSubmit={() => void run("submit")}
                  tabSize={2}
                  ariaLabel="SQL query editor"
                />
              </div>
              <p className="hidden items-center gap-3 border-t border-line px-4 py-2 text-micro text-fg-subtle sm:flex">
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌘</Kbd>
                  <Kbd>&apos;</Kbd> run on the sample
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌘</Kbd>
                  <Kbd>↵</Kbd> submit
                </span>
                <span className="ml-auto">SQLite · one SELECT or WITH query</span>
              </p>
            </Card>

            {response?.solved && (
              <p className="flex items-center gap-2 rounded-xl bg-success-soft px-4 py-3 text-small font-medium text-success-fg" role="status">
                <Check weight="bold" className="size-4" />
                Solved — your query matches on every dataset.
              </p>
            )}
            {response && lastMode === "submit" && !response.solved && response.result.status !== "compile_error" && response.result.status !== "internal_error" && (
              <p className="flex items-center gap-2 rounded-xl bg-warning-soft px-4 py-3 text-small text-fg" role="status">
                <Info className="size-4 text-warning-fg" />
                {response.result.passed} of {response.result.total} datasets match. Hidden datasets test the edge cases the question mentions.
              </p>
            )}

            <Card className="overflow-hidden">
              <CardBar
                actions={
                  <Segmented
                    size="sm"
                    value={tab}
                    onChange={setTab}
                    options={[
                      { value: "result", label: "Result" },
                      { value: "checks", label: response ? `Checks ${response.result.passed}/${response.result.total}` : "Checks" },
                    ]}
                  />
                }
              >
                {response && sample ? (
                  sampleMatch ? (
                    <span className="inline-flex items-center gap-1.5 text-success-fg">
                      <Check weight="bold" className="size-4" /> Matches the sample
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-danger-fg">
                      <X weight="bold" className="size-4" /> Doesn&apos;t match yet
                    </span>
                  )
                ) : (
                  <span className="text-fg-muted">Output</span>
                )}
              </CardBar>
              <div className="p-4" aria-live="polite">
                {!response && (
                  <p className="py-6 text-center text-small text-fg-subtle">
                    {running ? "Running…" : "Run your query to see its rows next to the expected ones."}
                  </p>
                )}
                {response && tab === "checks" && (
                  <TestList result={response.result} labelFor={(t) => (t.index === 0 ? "Sample data" : `Hidden dataset ${t.index}`)} expandable={false} />
                )}
                {response && tab === "result" && (
                  <div className="flex flex-col gap-4">
                    {!sample && <TestList result={response.result} labelFor={() => "Sample data"} expandable={false} />}
                    {sample?.error && (
                      <div className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3" role="alert">
                        <p className="text-small font-medium text-danger-fg">Your query failed</p>
                        <pre className="mt-1 font-mono text-caption whitespace-pre-wrap text-fg">{sample.error}</pre>
                      </div>
                    )}
                    {sample && sample.notes.length > 0 && (
                      <ul className="flex flex-col gap-1 text-small text-fg">
                        {sample.notes.map((n, i) => (
                          <li key={i} className="flex gap-2">
                            <Info className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                            {n}
                          </li>
                        ))}
                      </ul>
                    )}
                    {sample?.actual && (
                      <div className="flex flex-col gap-1.5">
                        <p className="text-caption font-medium text-fg-muted">
                          Your result · {sample.actual.rows.length} row{sample.actual.rows.length === 1 ? "" : "s"}
                          {sample.actual.truncated && " (cut off)"}
                        </p>
                        <ResultGrid columns={sample.actual.columns} rows={sample.actual.rows} marks={sampleMatch ? undefined : diff?.act} label="Your result" />
                      </div>
                    )}
                    {sample?.expected && !sampleMatch && (
                      <div className="flex flex-col gap-1.5">
                        <p className="text-caption font-medium text-fg-muted">Expected on the sample · {sample.expected.rows.length} rows</p>
                        <ResultGrid columns={sample.expected.columns} rows={sample.expected.rows} marks={diff?.exp} label="Expected result" />
                        <p className="flex flex-wrap gap-x-4 gap-y-1 text-micro text-fg-subtle">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="size-2.5 rounded-sm bg-danger-soft ring-1 ring-danger/30" /> not expected
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="size-2.5 rounded-sm bg-success-soft ring-1 ring-success/30" /> missing from yours
                          </span>
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
