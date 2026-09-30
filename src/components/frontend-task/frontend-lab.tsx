"use client";
import * as React from "react";
import { toast } from "sonner";
import {
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CircleX,
  Eye,
  Info,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownTrigger } from "@/components/ui/dropdown";
import { Markdown } from "@/components/ui/markdown";
import { ProgressBar } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { LabHeader, LargerScreenHint } from "@/components/whiteboard/lab-header";
import { ApiError, api } from "@/lib/api";
import {
  FRONTEND_DIFFICULTIES,
  FRONTEND_FILE_KEYS,
  FRONTEND_FILE_LABELS,
  FRONTEND_TEST_API,
  type FrontendDifficulty,
  type FrontendFileKey,
  type FrontendFiles,
  type FrontendGenerateResponse,
  type FrontendRevealResponse,
  type FrontendTask,
  type FrontendTestResult,
  type FrontendTipResponse,
} from "@/lib/frontend-task";
import { cn } from "@/lib/utils";
import { FileEditor, type FileEditorHandle } from "./file-editor";
import { Preview } from "./preview";
import { useSandboxRunner, validateTask } from "./runner";

/**
 * Labs → Frontend build: pick a task, edit HTML / CSS / JS with a live preview, run the tests (in this browser,
 * in a sandbox), get a short tip from Mira. Code, solved tasks and generated tasks are kept in localStorage.
 */

export interface FrontendLabProps {
  tasks: FrontendTask[];
  /** tips from Mira and new tasks are available */
  reviews: boolean;
}

interface Generated {
  task: FrontendTask;
  reference: FrontendFiles;
}

const K = {
  current: "pm-fe:current",
  solved: "pm-fe:solved",
  generated: "pm-fe:generated",
  files: (id: string) => `pm-fe:files:${id}`,
};

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: nothing is kept between visits
  }
}

function isFiles(v: unknown): v is FrontendFiles {
  const f = v as FrontendFiles | null;
  return Boolean(f && typeof f.html === "string" && typeof f.css === "string" && typeof f.js === "string");
}

const DIFFICULTY_STYLE: Record<FrontendDifficulty, string> = {
  easy: "bg-success-soft text-success-fg",
  medium: "bg-info-soft text-info-fg",
  hard: "bg-orange-soft text-orange-fg",
};

const noopSubscribe = () => () => {};

export function FrontendLab(props: FrontendLabProps) {
  const client = React.useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  if (!client) {
    return (
      <div className="flex flex-col gap-8">
        <Header />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-busy="true">
          <div className="skeleton h-96 rounded-2xl" />
          <div className="skeleton h-[560px] rounded-2xl" />
        </div>
      </div>
    );
  }
  return <Lab {...props} />;
}

function Header({ aside }: { aside?: React.ReactNode }) {
  return (
    <LabHeader
      title="Frontend build"
      description="Build small pieces of UI in plain HTML, CSS and JavaScript, watch them live, and run the tests."
      aside={aside}
    />
  );
}

function Lab({ tasks: curated, reviews }: FrontendLabProps) {
  const runner = useSandboxRunner();
  const [generated, setGenerated] = React.useState<Generated[]>(() =>
    read<Generated[]>(K.generated, []).filter((g) => g?.task?.id && isFiles(g.reference)),
  );
  const [solved, setSolved] = React.useState<string[]>(() => read<string[]>(K.solved, []));
  const all = React.useMemo(() => [...generated.map((g) => g.task), ...curated], [generated, curated]);
  const [currentId, setCurrentId] = React.useState<string>(() => {
    const saved = read<string | null>(K.current, null);
    return saved && [...read<Generated[]>(K.generated, []).map((g) => g.task), ...curated].some((t) => t?.id === saved)
      ? saved
      : curated[0].id;
  });
  const [generating, setGenerating] = React.useState(false);
  const task = all.find((t) => t.id === currentId) ?? curated[0];

  const pick = (id: string) => {
    setCurrentId(id);
    write(K.current, id);
  };

  const markSolved = (id: string) => {
    if (solved.includes(id)) return;
    const next = [...solved, id];
    setSolved(next);
    write(K.solved, next);
  };

  const generate = async (difficulty: FrontendDifficulty) => {
    setGenerating(true);
    const toastId = toast.loading("Writing a new task…");
    try {
      const res = await api<FrontendGenerateResponse>("/api/labs/frontend/generate", {
        body: { difficulty, exclude: all.map((t) => t.title) },
      });
      toast.loading("Checking that it works…", { id: toastId });
      const check = await validateTask(runner.run, res.task, res.reference);
      if (!check.ok) {
        if (check.reason === "busy") {
          toast.error("Tests are running — try again when they finish.", { id: toastId });
          return;
        }
        console.info(`[labs] generated task skipped: ${check.reason}`);
        toast.error("That task didn't pass its own checks, so it was skipped. Try again.", { id: toastId });
        return;
      }
      const next = [res, ...generated].slice(0, 10);
      setGenerated(next);
      write(K.generated, next);
      pick(res.task.id);
      toast.success(`Added “${res.task.title}”`, { id: toastId });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't create a new task. Please try again.", { id: toastId });
    } finally {
      setGenerating(false);
    }
  };

  const aside = (
    <>
      <Select
        aria-label="Task"
        className="w-64 max-w-full"
        value={task.id}
        onValueChange={pick}
        options={all.map((t) => ({
          value: t.id,
          label: t.title,
          description: `${FRONTEND_DIFFICULTIES[t.difficulty]}${solved.includes(t.id) ? " · solved" : ""}${t.source === "generated" ? " · new" : ""}`,
        }))}
      />
      {reviews && (
        <Dropdown modal={false}>
          <DropdownTrigger asChild>
            <Button variant="secondary" loading={generating}>
              {!generating && <Sparkles />}
              New task
              <ChevronDown className="text-fg-subtle" />
            </Button>
          </DropdownTrigger>
          <DropdownContent>
            <DropdownLabel>How hard?</DropdownLabel>
            {(Object.keys(FRONTEND_DIFFICULTIES) as FrontendDifficulty[]).map((d) => (
              <DropdownItem key={d} onSelect={() => void generate(d)}>
                {FRONTEND_DIFFICULTIES[d]}
              </DropdownItem>
            ))}
          </DropdownContent>
        </Dropdown>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-8">
      <Header aside={aside} />
      <LabBody
        key={task.id}
        task={task}
        reference={task.source === "generated" ? (generated.find((g) => g.task.id === task.id)?.reference ?? null) : null}
        run={runner.run}
        onSolved={() => markSolved(task.id)}
      />
      {runner.frame}
    </div>
  );
}

type Row = FrontendTestResult | { name: string; status: "pending" | "running"; message?: undefined; ms?: undefined };

function LabBody({
  task,
  reference,
  run,
  onSolved,
}: {
  task: FrontendTask;
  /** generated tasks carry their own reference */
  reference: FrontendFiles | null;
  run: ReturnType<typeof useSandboxRunner>["run"];
  onSolved: () => void;
}) {
  const editor = React.useRef<FileEditorHandle>(null);
  const [files, setFiles] = React.useState<FrontendFiles>(() => {
    const saved = read<unknown>(K.files(task.id), null);
    return isFiles(saved) ? saved : task.starter;
  });
  const [active, setActive] = React.useState<FrontendFileKey>("js");
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [running, setRunning] = React.useState(false);
  const [tip, setTip] = React.useState<string | null>(null);
  const [tipLoading, setTipLoading] = React.useState(false);
  const [resetOpen, setResetOpen] = React.useState(false);
  const [solution, setSolution] = React.useState<FrontendFiles | null>(null);
  const [revealOpen, setRevealOpen] = React.useState(false);
  const [revealing, setRevealing] = React.useState(false);

  React.useEffect(() => {
    const t = setTimeout(() => write(K.files(task.id), files), 400);
    return () => clearTimeout(t);
  }, [files, task.id]);

  const onChange = React.useCallback((key: FrontendFileKey, value: string) => setFiles((f) => (f[key] === value ? f : { ...f, [key]: value })), []);

  const askTip = async (results: FrontendTestResult[]) => {
    setTipLoading(true);
    try {
      const res = await api<FrontendTipResponse>("/api/labs/frontend/tip", {
        body: {
          taskId: task.id,
          task: task.source === "generated" ? { title: task.title, brief: task.brief } : undefined,
          results: results.map((r) => ({ name: r.name, status: r.status, message: r.message?.slice(0, 700) })),
          files,
        },
      });
      setTip(res.tip);
    } catch {
      setTip(null);
    } finally {
      setTipLoading(false);
    }
  };

  const runTests = async () => {
    if (running) return;
    setRunning(true);
    setTip(null);
    setRows(task.tests.map((t, i) => ({ name: t.name, status: i === 0 ? "running" : "pending" })));
    const results = await run(files, task.tests, (i, r) =>
      setRows((rs) => rs?.map((x, j) => (j === i ? r : j === i + 1 ? { name: x.name, status: "running" } : x)) ?? rs),
    );
    setRunning(false);
    if (!results) return;
    if (results.every((r) => r.status === "passed")) onSolved();
    void askTip(results);
  };

  const reset = () => {
    setFiles(task.starter);
    editor.current?.setAll(task.starter);
    setRows(null);
    setTip(null);
    setResetOpen(false);
  };

  const reveal = async () => {
    if (reference) {
      setSolution(reference);
      return;
    }
    setRevealing(true);
    try {
      const res = await api<FrontendRevealResponse>("/api/labs/frontend/reveal", { body: { taskId: task.id } });
      setSolution(res.solution);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't load the solution. Please try again.");
    } finally {
      setRevealing(false);
    }
  };

  const loadSolution = () => {
    if (!solution) return;
    setFiles(solution);
    editor.current?.setAll(solution);
    setRevealOpen(false);
    toast("Solution loaded. Undo in the editor to get your code back.");
  };

  const passed = rows?.filter((r) => r.status === "passed").length ?? 0;
  const finished = rows != null && !running;

  return (
    <div className="flex flex-col gap-5">
      <LargerScreenHint>Coding is easiest on a larger screen, but everything works here too.</LargerScreenHint>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* ── brief, tests, tip ── */}
        <div className="flex min-w-0 flex-col gap-4">
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6" aria-labelledby="fe-title">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("rounded-full px-2.5 py-0.5 text-caption font-medium", DIFFICULTY_STYLE[task.difficulty])}>
                {FRONTEND_DIFFICULTIES[task.difficulty]}
              </span>
              {task.tags.map((t) => (
                <span key={t} className="rounded-full border border-line px-2.5 py-0.5 text-caption text-fg-muted">
                  {t}
                </span>
              ))}
            </div>
            <h2 id="fe-title" className="mt-3 text-title-sm font-semibold tracking-[-0.02em] text-fg">
              {task.title}
            </h2>
            <Markdown className="mt-3 text-body">{task.brief}</Markdown>
            <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
              <Button size="sm" variant="ghost" onClick={() => setResetOpen(true)}>
                <RotateCcw />
                Start over
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSolution(null);
                  setRevealOpen(true);
                }}
              >
                <Eye />
                Show solution
              </Button>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-surface shadow-soft" aria-labelledby="fe-tests">
            <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-3">
              <div>
                <h3 id="fe-tests" className="text-body font-semibold text-fg">
                  Tests
                </h3>
                <p className="mt-0.5 text-caption text-fg-subtle" aria-live="polite">
                  {running
                    ? `Running ${Math.min((rows?.findIndex((r) => r.status === "running") ?? 0) + 1, task.tests.length)} of ${task.tests.length}…`
                    : finished
                      ? `${passed} of ${task.tests.length} passing`
                      : `${task.tests.length} tests · run them whenever you like`}
                </p>
              </div>
              <Button onClick={() => void runTests()} loading={running} className="bg-accent-solid hover:bg-accent-solid-hover">
                {!running && <Play weight="fill" />}
                Run tests
              </Button>
            </div>
            {finished && (
              <div className="px-5 pb-2">
                <ProgressBar value={task.tests.length ? passed / task.tests.length : 0} tone={passed === task.tests.length ? "success" : "accent"} />
              </div>
            )}
            <ol className="flex flex-col px-2 pb-2">
              {task.tests.map((t, i) => (
                <TestRow key={t.name} name={t.name} code={t.code} row={rows?.[i] ?? null} />
              ))}
            </ol>
            <div className="flex items-start gap-2 border-t border-line px-5 py-3.5 text-caption text-fg-subtle">
              <Info className="mt-px size-3.5 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <p>Tests run in your browser, in a sealed-off copy of your page. This is practice, not a proctored check.</p>
                <details className="mt-1">
                  <summary className="cursor-pointer text-fg-muted underline-offset-2 hover:underline">How tests work</summary>
                  <pre className="mt-2 rounded-xl border border-line bg-surface-2 p-3 font-mono text-micro whitespace-pre-wrap text-fg-muted">
                    {FRONTEND_TEST_API}
                  </pre>
                </details>
              </div>
            </div>
          </section>

          {(tip || tipLoading) && (
            <section aria-live="polite" className="flex gap-3 rounded-2xl border border-accent/20 bg-accent-soft p-4">
              <span className="mt-0.5 size-7 shrink-0 rounded-full bg-brand shadow-soft" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-caption font-semibold text-accent">Mira</p>
                {tipLoading ? (
                  <div className="mt-1.5 flex flex-col gap-1.5" aria-label="Mira is thinking">
                    <div className="skeleton h-3 w-11/12 rounded" />
                    <div className="skeleton h-3 w-2/3 rounded" />
                  </div>
                ) : (
                  <p className="mt-0.5 text-body text-pretty text-fg">{tip}</p>
                )}
              </div>
            </section>
          )}
        </div>

        {/* ── editor + preview ── */}
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24">
          <section className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-soft" aria-label="Code">
            <div className="flex h-12 items-center justify-between gap-2 border-b border-line px-2">
              <div role="tablist" aria-label="Files" className="flex items-center gap-0.5">
                {FRONTEND_FILE_KEYS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={active === k}
                    onClick={() => setActive(k)}
                    className={cn(
                      "relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-small font-medium transition-colors",
                      active === k ? "bg-surface-2 text-fg" : "text-fg-muted hover:text-fg",
                    )}
                  >
                    {FRONTEND_FILE_LABELS[k]}
                    {files[k] !== task.starter[k] && <span className="size-1.5 rounded-full bg-accent" aria-label="edited" />}
                  </button>
                ))}
              </div>
              <span className="hidden pr-2 text-caption text-fg-subtle sm:inline">⌘/Ctrl + Enter runs the tests</span>
            </div>
            <div className="h-[340px] bg-[var(--editor-bg)] sm:h-[400px]">
              <FileEditor taskId={task.id} active={active} files={files} onChange={onChange} onRun={() => void runTests()} handleRef={editor} />
            </div>
          </section>
          <Preview files={files} className="h-[320px] sm:h-[360px]" />
        </div>
      </div>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent title="Start over?" description="Your code for this task will be replaced with the starter files.">
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Keep my code</Button>
            </DialogClose>
            <Button variant="danger" onClick={reset}>
              Start over
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={revealOpen} onOpenChange={setRevealOpen}>
        <DialogContent
          title={solution ? "Solution" : "Show the solution?"}
          description={
            solution
              ? "One clean way to do it — yours can differ and still pass."
              : "You’ll learn more by getting there yourself. Try running the tests and reading Mira’s tip first."
          }
          className="max-w-2xl"
        >
          {solution ? <SolutionView solution={solution} onLoad={loadSolution} /> : (
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="ghost">Keep trying</Button>
              </DialogClose>
              <Button variant="secondary" loading={revealing} onClick={() => void reveal()}>
                Show solution
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TestRow({ name, code, row }: { name: string; code: string; row: Row | null }) {
  const [open, setOpen] = React.useState(false);
  const status = row?.status ?? "idle";
  const icon =
    status === "passed" ? (
      <CircleCheck weight="fill" className="size-[18px] text-success" aria-label="Passed" />
    ) : status === "failed" || status === "error" ? (
      <CircleX weight="fill" className="size-[18px] text-danger" aria-label="Failed" />
    ) : status === "timeout" ? (
      <Timer weight="fill" className="size-[18px] text-warning" aria-label="Timed out" />
    ) : status === "running" ? (
      <Spinner className="size-[18px] text-accent" />
    ) : (
      <CircleDashed className="size-[18px] text-fg-subtle" aria-label="Not run" />
    );
  return (
    <li className="rounded-xl">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-surface-2"
      >
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-small font-medium text-fg">{name}</span>
          {row?.message && <span className="mt-0.5 block text-caption break-words text-danger-fg">{row.message}</span>}
        </span>
        {row?.ms != null && <span className="shrink-0 text-micro text-fg-subtle tabular-nums">{row.ms} ms</span>}
        <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-fg-subtle transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <pre className="mx-3 mb-2 overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-caption text-fg-muted">
          {code}
        </pre>
      )}
    </li>
  );
}

function SolutionView({ solution, onLoad }: { solution: FrontendFiles; onLoad: () => void }) {
  const [tab, setTab] = React.useState<FrontendFileKey>("js");
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        size="sm"
        value={tab}
        onChange={setTab}
        options={FRONTEND_FILE_KEYS.map((k) => ({ value: k, label: FRONTEND_FILE_LABELS[k] }))}
      />
      <pre className="max-h-[50vh] overflow-auto rounded-xl border border-line bg-surface-2 p-4 font-mono text-caption text-fg">{solution[tab]}</pre>
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="ghost">Close</Button>
        </DialogClose>
        <Button onClick={onLoad} className="bg-accent-solid hover:bg-accent-solid-hover">
          Load into the editor
        </Button>
      </div>
    </div>
  );
}
