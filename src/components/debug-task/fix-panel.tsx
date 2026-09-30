"use client";
import * as React from "react";
import { Check, ChevronDown, Eye, Lightbulb, PaperPlaneRight, Play, RotateCcw, Wrench } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { Segmented } from "@/components/ui/segmented";
import { BUG_KIND_LABELS, type DebugReveal, type DebugRunResponse, type DebugTaskSummary, type PublicDebugTask, type RunMode } from "@/lib/formats";
import { LANGUAGE_LABELS, type Difficulty, type Language } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LabEditor } from "../sql/lab-editor";
import {
  Card,
  CardBar,
  DifficultyBadge,
  ErrorNote,
  GenerateDialog,
  Kbd,
  OptionPills,
  SourceBadge,
  TaskPicker,
  TestList,
  errorText,
  labApi,
  loadDraft,
  saveDraft,
} from "../sql/lab-kit";
import { DiffView } from "./diff-view";

const MONACO: Record<Language, string> = { python: "python", javascript: "javascript", cpp: "cpp", java: "java" };
const SHORT: Record<Language, string> = { python: "Python", javascript: "JavaScript", cpp: "C++", java: "Java" };
const draftKey = (id: string, lang: Language) => `pm-labs:debug:${id}:${lang}`;

function RevealCard({ reveal, solved }: { reveal: DebugReveal; solved: boolean }) {
  return (
    <Card className="overflow-hidden">
      <CardBar>
        {solved ? <Check weight="bold" className="size-4 text-success-fg" /> : <Eye className="size-4 text-fg-muted" />}
        What was wrong
      </CardBar>
      <div className="flex flex-col gap-4 p-4">
        <ul className="flex flex-col gap-3">
          {reveal.notes.map((n, i) => (
            <li key={i} className="flex flex-col gap-1">
              {reveal.bugKinds[i] && (
                <Badge tone="neutral" className="w-fit">
                  {BUG_KIND_LABELS[reveal.bugKinds[i]]}
                </Badge>
              )}
              <Markdown className="text-small">{n}</Markdown>
            </li>
          ))}
        </ul>
        {reveal.diff && (
          <div className="flex flex-col gap-1.5">
            <p className="text-caption font-medium text-fg-muted">The fix</p>
            <DiffView diff={reveal.diff} />
          </div>
        )}
      </div>
    </Card>
  );
}

export function FixPanel({
  tasks: initialTasks,
  initial,
  runnerAvailable,
  canGenerate,
}: {
  tasks: DebugTaskSummary[];
  initial: PublicDebugTask | null;
  runnerAvailable: boolean;
  canGenerate: boolean;
}) {
  const [tasks, setTasks] = React.useState(initialTasks);
  const [task, setTask] = React.useState<PublicDebugTask | null>(initial);
  const [language, setLanguage] = React.useState<Language>(initial?.languages[0] ?? "python");
  // the editor only renders on the client, so reading a saved draft here can't cause a hydration mismatch
  const [code, setCode] = React.useState(() =>
    initial ? (loadDraft(draftKey(initial.id, initial.languages[0])) ?? initial.buggyCode[initial.languages[0]] ?? "") : "",
  );
  const [loading, setLoading] = React.useState(false);
  const [running, setRunning] = React.useState<RunMode | null>(null);
  const [response, setResponse] = React.useState<DebugRunResponse | null>(null);
  const [reveal, setReveal] = React.useState<DebugReveal | null>(null);
  const [confirmGiveUp, setConfirmGiveUp] = React.useState(false);
  const [showProblem, setShowProblem] = React.useState(true);
  const [showHint, setShowHint] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [genDifficulty, setGenDifficulty] = React.useState<Difficulty>(3);
  const [genLanguage, setGenLanguage] = React.useState<Language>("python");

  const reset = (t: PublicDebugTask, lang: Language) => {
    setLanguage(lang);
    setCode(loadDraft(draftKey(t.id, lang)) ?? t.buggyCode[lang] ?? "");
    setResponse(null);
    setReveal(null);
    setConfirmGiveUp(false);
    setShowHint(false);
  };

  const select = async (id: string) => {
    if (id === task?.id) return;
    setLoading(true);
    setError(null);
    try {
      const { task: t } = await labApi<{ task: PublicDebugTask }>(`/api/labs/debug?id=${encodeURIComponent(id)}`);
      setTask(t);
      reset(t, t.languages[0]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const onCode = (v: string) => {
    setCode(v);
    if (task) saveDraft(draftKey(task.id, language), v);
  };

  const run = async (mode: RunMode) => {
    if (!task || running) return;
    setRunning(mode);
    setError(null);
    try {
      const res = await labApi<DebugRunResponse>("/api/labs/debug/run", { id: task.id, language, code, mode });
      setResponse(res);
      if (res.reveal) setReveal(res.reveal);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRunning(null);
    }
  };

  const giveUp = async () => {
    if (!task) return;
    try {
      const { reveal: r } = await labApi<{ reveal: DebugReveal }>("/api/labs/debug/reveal", { id: task.id, language });
      setReveal(r);
      setConfirmGiveUp(false);
    } catch (err) {
      setError(errorText(err));
    }
  };

  const generate = async (): Promise<string | null> => {
    try {
      const { task: s } = await labApi<{ task: DebugTaskSummary }>("/api/labs/debug/generate", {
        kind: "debug",
        difficulty: genDifficulty,
        language: genLanguage,
      });
      setTasks((ts) => [s, ...ts.filter((x) => x.id !== s.id)]);
      await select(s.id);
      return null;
    } catch (err) {
      return errorText(err);
    }
  };

  const solved = Boolean(response?.solved);

  return (
    <div className="flex flex-col gap-6">
      <TaskPicker
        label="Choose an exercise"
        items={tasks.map((t) => ({
          ...t,
          detail: `${t.bugCount} bug${t.bugCount === 1 ? "" : "s"} · ${t.languages.map((l) => SHORT[l]).join(", ")}`,
        }))}
        value={task?.id ?? null}
        onChange={select}
        generate={
          <GenerateDialog
            buttonLabel="New exercise for me"
            title="A new bug hunt"
            description="We take a problem at your level, plant realistic bugs in a working solution, and check that the tests catch them."
            busyText="Planting bugs and checking them against the tests… this can take a minute."
            onGenerate={generate}
            disabled={!canGenerate}
            disabledReason="New exercises aren't available right now."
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
              label="Language"
              value={genLanguage}
              onChange={setGenLanguage}
              options={[
                { value: "python", label: "Python" },
                { value: "javascript", label: "JavaScript" },
              ]}
            />
          </GenerateDialog>
        }
      />

      {error && <ErrorNote>{error}</ErrorNote>}

      {task && (
        <div className={cn("grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]", loading && "pointer-events-none opacity-60")}>
          <Card className="min-w-0 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <DifficultyBadge difficulty={task.difficulty} />
              <Badge tone="danger" className="text-danger-fg">
                <Wrench />
                {task.bugCount} bug{task.bugCount === 1 ? "" : "s"} to fix
              </Badge>
              <SourceBadge source={task.source} />
            </div>
            <h2 className="mt-3 text-title-sm font-semibold tracking-[-0.02em] text-fg">{task.title}</h2>
            <p className="mt-2 text-small text-fg-muted">
              This program is almost right. Find the bug{task.bugCount === 1 ? "" : "s"}, fix {task.bugCount === 1 ? "it" : "them"} with small
              changes, and submit — the fix has to pass all {task.totalTests} tests.
            </p>
            <div className="mt-4">
              {showHint ? (
                <p className="flex gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-small text-fg">
                  <Lightbulb className="mt-0.5 size-4 shrink-0 text-warning-fg" />
                  {task.hint}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-small font-medium text-fg-muted hover:text-fg"
                >
                  <Lightbulb className="size-4" />
                  Show a hint
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowProblem((o) => !o)}
              aria-expanded={showProblem}
              className="mt-5 flex w-full cursor-pointer items-center justify-between border-t border-line pt-4 text-small font-semibold text-fg"
            >
              The problem the program solves
              <ChevronDown className={cn("size-4 text-fg-subtle transition-transform", showProblem && "rotate-180")} />
            </button>
            {showProblem && (
              <div className="mt-3 flex flex-col gap-4">
                <Markdown className="text-body">{task.statement}</Markdown>
                <div>
                  <p className="text-caption font-semibold text-fg-muted">Input</p>
                  <Markdown className="mt-1 text-small">{task.inputFormat}</Markdown>
                </div>
                <div>
                  <p className="text-caption font-semibold text-fg-muted">Output</p>
                  <Markdown className="mt-1 text-small">{task.outputFormat}</Markdown>
                </div>
                {task.constraints.length > 0 && (
                  <ul className="list-disc pl-5 text-small text-fg-muted">
                    {task.constraints.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                )}
                {task.examples.map((ex, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-2">
                    <div className="min-w-0">
                      <p className="text-micro font-medium tracking-wide text-fg-subtle uppercase">Example {i + 1} · input</p>
                      <pre className="mt-1 overflow-auto rounded-lg bg-surface-2 px-3 py-2 font-mono text-caption text-fg">{ex.input}</pre>
                    </div>
                    <div className="min-w-0">
                      <p className="text-micro font-medium tracking-wide text-fg-subtle uppercase">Output</p>
                      <pre className="mt-1 overflow-auto rounded-lg bg-surface-2 px-3 py-2 font-mono text-caption text-fg">{ex.output}</pre>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="flex min-w-0 flex-col gap-4">
            <Card className="overflow-hidden">
              <CardBar
                actions={
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        saveDraft(draftKey(task.id, language), null);
                        setCode(task.buggyCode[language] ?? "");
                      }}
                      aria-label="Restore the original program"
                      title="Restore the original program"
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
                {task.languages.length > 1 ? (
                  <Segmented
                    size="sm"
                    value={language}
                    onChange={(l) => reset(task, l)}
                    options={task.languages.map((l) => ({ value: l, label: SHORT[l] }))}
                  />
                ) : (
                  <span className="text-caption text-fg-muted">{LANGUAGE_LABELS[language]}</span>
                )}
              </CardBar>
              <div className="h-80 sm:h-[26rem]">
                <LabEditor
                  path={`labs-debug-${task.id}-${language}`}
                  language={MONACO[language]}
                  value={code}
                  onChange={onCode}
                  onRun={() => void run("run")}
                  onSubmit={() => void run("submit")}
                  tabSize={language === "python" || language === "java" || language === "cpp" ? 4 : 2}
                  ariaLabel="Program editor"
                />
              </div>
              <p className="hidden items-center gap-3 border-t border-line px-4 py-2 text-micro text-fg-subtle sm:flex">
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌘</Kbd>
                  <Kbd>&apos;</Kbd> run the examples
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>⌘</Kbd>
                  <Kbd>↵</Kbd> submit
                </span>
                {response && (
                  <span className="ml-auto">
                    {response.changedLines} line{response.changedLines === 1 ? "" : "s"} changed
                  </span>
                )}
              </p>
            </Card>

            {!runnerAvailable && <ErrorNote>Running code isn&apos;t available right now.</ErrorNote>}

            {solved && (
              <p className="flex items-center gap-2 rounded-xl bg-success-soft px-4 py-3 text-small font-medium text-success-fg" role="status">
                <Check weight="bold" className="size-4" />
                Fixed — every test passes, with {response?.changedLines} changed line{response?.changedLines === 1 ? "" : "s"}.
              </p>
            )}

            {response && (
              <Card className="p-4" aria-live="polite">
                <TestList result={response.result} labelFor={(t) => (t.hidden ? `Hidden test ${t.index + 1}` : `Example ${t.index + 1}`)} />
              </Card>
            )}

            {reveal ? (
              <RevealCard reveal={reveal} solved={solved} />
            ) : (
              <div className="flex justify-end">
                {confirmGiveUp ? (
                  <div className="flex flex-wrap items-center justify-end gap-2 text-small text-fg-muted">
                    Show the bugs and the fix?
                    <Button variant="ghost" size="sm" onClick={() => setConfirmGiveUp(false)}>
                      Keep trying
                    </Button>
                    <Button variant="secondary" size="sm" onClick={giveUp}>
                      Show me
                    </Button>
                  </div>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => setConfirmGiveUp(true)}>
                    <Eye />
                    Show the bugs
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
