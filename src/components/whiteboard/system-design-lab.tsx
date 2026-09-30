"use client";
import * as React from "react";
import { toast } from "sonner";
import { Check, ListChecks, Mic, RefreshCw, Sparkles, Stop } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ApiError, api } from "@/lib/api";
import {
  SYS_DESIGN_LEVELS,
  SYS_DESIGN_NOTES_MAX,
  serializeDiagram,
  type SysDesignFeedback,
  type SysDesignLevel,
  type SysDesignPromptView,
  type SysDesignStageId,
} from "@/lib/diagram";
import { ROLE_PRESETS } from "@/lib/roles";
import type { RoleId } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LabHeader, LargerScreenHint } from "./lab-header";
import { SysDesignFeedbackPanel } from "./sysdesign-feedback";
import { Whiteboard, type WhiteboardHandle } from "./whiteboard";

/**
 * Labs → System design: a question with its five stages as a checklist, the whiteboard, a notes box (typed or
 * dictated), and "Get feedback". Everything the candidate does is kept per question in this browser.
 */

export interface SystemDesignLabProps {
  prompts: SysDesignPromptView[];
  /** the question to open (the role's first question by default) */
  initialPromptId: string;
  /** asked for in the URL (?prompt=): wins over the last question opened in this browser */
  requestedPromptId?: string | null;
  roleId: RoleId;
  level: SysDesignLevel;
  /** full written reviews / new questions are available */
  reviews: boolean;
}

const K = {
  generated: "pm-sd:generated",
  current: "pm-sd:current",
  seen: "pm-sd:seen",
  notes: (id: string) => `pm-sd:notes:${id}`,
  checks: (id: string) => `pm-sd:checks:${id}`,
  feedback: (id: string) => `pm-sd:feedback:${id}`,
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
    // storage unavailable: work continues, it just isn't kept
  }
}

const OUTLINE = `Requirements
-

Estimates
-

API and data model
-

Deep dive
-

Trade-offs
- `;

const GRADING_STEPS = ["Reading your board…", "Checking each stage…", "Writing your feedback…"];

const noopSubscribe = () => () => {};

export function SystemDesignLab(props: SystemDesignLabProps) {
  const client = React.useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  return (
    <div className="flex flex-col gap-8">
      <LabHeader
        title="System design"
        description="Sketch a design on the whiteboard, jot your reasoning, and get stage-by-stage feedback with the follow-up an interviewer would ask next."
      />
      {client ? <Lab {...props} /> : <LabSkeleton />}
    </div>
  );
}

function LabSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]" aria-busy="true">
      <div className="skeleton h-96 rounded-2xl" />
      <div className="skeleton h-[560px] rounded-2xl" />
    </div>
  );
}

function Lab({ prompts: curated, initialPromptId, requestedPromptId, roleId: initialRole, level: initialLevel, reviews }: SystemDesignLabProps) {
  const [generated, setGenerated] = React.useState<SysDesignPromptView[]>(() => read(K.generated, []));
  const [roleId, setRoleId] = React.useState<RoleId>(initialRole);
  const [level, setLevel] = React.useState<SysDesignLevel>(initialLevel);
  const all = React.useMemo(() => [...generated, ...curated], [generated, curated]);
  const [currentId, setCurrentId] = React.useState<string>(() => {
    const pick = requestedPromptId ?? read<string | null>(K.current, null) ?? initialPromptId;
    return [...read<SysDesignPromptView[]>(K.generated, []), ...curated].some((p) => p.id === pick) ? pick : initialPromptId;
  });
  const prompt = all.find((p) => p.id === currentId) ?? curated[0];
  const [seen, setSeen] = React.useState<string[]>(() => read<string[]>(K.seen, []));
  const markSeen = (ids: string[]) => {
    setSeen(ids);
    write(K.seen, ids);
  };

  return (
    <LabBody
      key={prompt.id}
      prompt={prompt}
      all={all}
      roleId={roleId}
      level={level}
      reviews={reviews}
      seen={seen}
      onSeen={markSeen}
      onRole={setRoleId}
      onLevel={setLevel}
      onPick={(id) => {
        setCurrentId(id);
        write(K.current, id);
      }}
      onGenerated={(p) => {
        const next = [p, ...generated.filter((g) => g.id !== p.id)].slice(0, 12);
        setGenerated(next);
        write(K.generated, next);
        setCurrentId(p.id);
        write(K.current, p.id);
      }}
    />
  );
}

function LabBody({
  prompt,
  all,
  roleId,
  level,
  reviews,
  seen,
  onSeen,
  onRole,
  onLevel,
  onPick,
  onGenerated,
}: {
  prompt: SysDesignPromptView;
  all: SysDesignPromptView[];
  roleId: RoleId;
  level: SysDesignLevel;
  reviews: boolean;
  /** question ids already opened (so "new question" doesn't repeat them) */
  seen: string[];
  onSeen: (ids: string[]) => void;
  onRole: (r: RoleId) => void;
  onLevel: (l: SysDesignLevel) => void;
  onPick: (id: string) => void;
  onGenerated: (p: SysDesignPromptView) => void;
}) {
  const board = React.useRef<WhiteboardHandle>(null);
  const notesRef = React.useRef<HTMLTextAreaElement>(null);
  const feedbackRef = React.useRef<HTMLDivElement>(null);
  const [notes, setNotes] = React.useState<string>(() => read(K.notes(prompt.id), ""));
  const [checks, setChecks] = React.useState<Partial<Record<SysDesignStageId, boolean>>>(() => read(K.checks(prompt.id), {}));
  const [feedback, setFeedback] = React.useState<SysDesignFeedback | null>(() => read(K.feedback(prompt.id), null));
  const [grading, setGrading] = React.useState(false);
  const [gradingStep, setGradingStep] = React.useState(0);
  const [generating, setGenerating] = React.useState(false);
  const [boardText, setBoardText] = React.useState("");

  // notes autosave
  React.useEffect(() => {
    const t = setTimeout(() => write(K.notes(prompt.id), notes), 400);
    return () => clearTimeout(t);
  }, [notes, prompt.id]);

  // rotating progress copy while a review runs
  React.useEffect(() => {
    if (!grading) return;
    const t = setInterval(() => setGradingStep((s) => Math.min(GRADING_STEPS.length - 1, s + 1)), 9000);
    return () => clearInterval(t);
  }, [grading]);

  const toggleCheck = (id: SysDesignStageId) => {
    const next = { ...checks, [id]: !checks[id] };
    setChecks(next);
    write(K.checks(prompt.id), next);
  };

  const newQuestion = async () => {
    setGenerating(true);
    const ask = (exclude: string[]) =>
      api<{ prompt: SysDesignPromptView; generated: boolean }>("/api/labs/system-design/prompt", {
        body: { roleId, level, exclude: exclude.slice(-50) },
      });
    try {
      const titles = new Map(all.map((p) => [p.id, p.title]));
      const seenNow = [...new Set([...seen, prompt.id])];
      const exclude = seenNow.flatMap((id) => [id, titles.get(id) ?? ""]).filter(Boolean);
      let res = await ask(exclude);
      let nextSeen = seenNow;
      if (!res.generated && seenNow.includes(res.prompt.id)) {
        // every question has been opened: start the round again (still skipping the current one)
        nextSeen = [prompt.id];
        res = await ask([prompt.id, prompt.title]);
      }
      onSeen([...new Set([...nextSeen, res.prompt.id])]);
      if (res.generated) onGenerated(res.prompt);
      else onPick(res.prompt.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't get a new question. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const getFeedback = async () => {
    const doc = board.current?.getDoc();
    if (!doc || (doc.nodes.length === 0 && notes.trim().length < 20)) {
      toast("Add something to the board or your notes first.");
      return;
    }
    setGrading(true);
    setGradingStep(0);
    try {
      let png: string | null = null;
      if (reviews && doc.nodes.length > 0) {
        try {
          png = (await board.current?.exportPng()) ?? null;
        } catch {
          png = null; // the text version of the board is still sent
        }
      }
      const { feedback: fb } = await api<{ feedback: SysDesignFeedback }>("/api/labs/system-design/grade", {
        body: { promptId: prompt.id, prompt: { title: prompt.title, brief: prompt.brief }, diagram: doc, notes, png },
      });
      setFeedback(fb);
      write(K.feedback(prompt.id), fb);
      requestAnimationFrame(() => feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't get feedback. Please try again.");
    } finally {
      setGrading(false);
    }
  };

  const useQuestion = (q: string) => {
    const next = `${notes.trimEnd()}${notes.trim() ? "\n\n" : ""}Follow-up: ${q}\n- `;
    setNotes(next.slice(0, SYS_DESIGN_NOTES_MAX));
    requestAnimationFrame(() => {
      const el = notesRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const scoreOf = (id: SysDesignStageId) => feedback?.stages.find((s) => s.id === id)?.score ?? null;
  const done = prompt.stages.filter((s) => checks[s.id]).length;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
      {/* ── question + stages ── */}
      <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="outline">{SYS_DESIGN_LEVELS[prompt.level]}</Badge>
            {prompt.source === "generated" && (
              <Badge tone="accent">
                <Sparkles aria-hidden />
                New for you
              </Badge>
            )}
          </div>
          <h2 className="mt-3 text-title-sm font-semibold tracking-[-0.02em] text-balance text-fg">{prompt.title}</h2>
          <p className="mt-2 text-body text-pretty text-fg-muted">{prompt.brief}</p>
          {prompt.constraints.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1.5 border-t border-line pt-3">
              {prompt.constraints.map((c) => (
                <li key={c} className="flex gap-2 text-small text-fg">
                  <span className="mt-2 size-1 shrink-0 rounded-full bg-accent" aria-hidden />
                  {c}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
            <Select
              size="sm"
              aria-label="Question"
              value={prompt.id}
              onValueChange={onPick}
              options={all.map((p) => ({
                value: p.id,
                label: p.title,
                description: `${SYS_DESIGN_LEVELS[p.level]}${p.source === "generated" ? " · new for you" : ""}`,
              }))}
            />
            <details className="group">
              <summary className="cursor-pointer list-none text-small font-medium text-fg-muted hover:text-fg [&::-webkit-details-marker]:hidden">
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCw className="size-3.5" aria-hidden />
                  {reviews ? "Get a new question" : "Another question"}
                </span>
              </summary>
              <div className="mt-3 flex flex-col gap-2.5">
                <Select
                  size="sm"
                  aria-label="Role"
                  value={roleId}
                  onValueChange={onRole}
                  options={ROLE_PRESETS.map((r) => ({ value: r.id, label: r.label }))}
                />
                <Segmented
                  size="sm"
                  className="grid w-full grid-cols-3"
                  value={level}
                  onChange={onLevel}
                  options={(Object.keys(SYS_DESIGN_LEVELS) as SysDesignLevel[]).map((l) => ({ value: l, label: SYS_DESIGN_LEVELS[l] }))}
                />
                <Button size="sm" variant="secondary" loading={generating} onClick={newQuestion}>
                  {generating ? "Writing a question…" : "New question"}
                </Button>
              </div>
            </details>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-body font-semibold text-fg">
              <ListChecks className="size-4 text-accent" aria-hidden />
              Stages
            </h3>
            <span className="text-caption text-fg-subtle tabular-nums">
              {done} of {prompt.stages.length}
            </span>
          </div>
          <ol className="mt-3 flex flex-col">
            {prompt.stages.map((s, i) => {
              const on = Boolean(checks[s.id]);
              const score = scoreOf(s.id);
              return (
                <li key={s.id} className="flex gap-3 border-t border-line py-3 first:border-t-0 first:pt-1 last:pb-0">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`${s.label} done`}
                    onClick={() => toggleCheck(s.id)}
                    className={cn(
                      "mt-0.5 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors",
                      on ? "border-accent-solid bg-accent-solid text-white" : "border-line-strong bg-surface hover:border-accent",
                    )}
                  >
                    {on ? <Check className="size-3.5" weight="bold" aria-hidden /> : <span className="text-micro text-fg-subtle">{i + 1}</span>}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn("text-small font-semibold", on ? "text-fg-muted" : "text-fg")}>{s.label}</span>
                      {score != null && <StageScore score={score} />}
                    </div>
                    <p className="mt-0.5 text-small text-pretty text-fg-muted">{s.ask}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </aside>

      {/* ── board, notes, feedback ── */}
      <div className="flex min-w-0 flex-col gap-4">
        <LargerScreenHint>The whiteboard is easiest on a larger screen. On a phone you can look around and make small edits.</LargerScreenHint>
        <Whiteboard
          storageKey={`sd:${prompt.id}`}
          handleRef={board}
          label={`Whiteboard for: ${prompt.title}`}
          className="h-[440px] sm:h-[560px] lg:h-[620px]"
        />

        <div className="rounded-2xl border border-line bg-surface p-4 shadow-soft sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="sd-notes" className="text-body font-semibold text-fg">
              Your notes
            </label>
            <div className="flex items-center gap-1">
              {!notes.trim() && (
                <Button size="sm" variant="ghost" onClick={() => setNotes(OUTLINE)}>
                  Add an outline
                </Button>
              )}
              <Dictate onText={(t) => setNotes((n) => `${n}${n && !/\s$/.test(n) ? " " : ""}${t}`.slice(0, SYS_DESIGN_NOTES_MAX))} />
            </div>
          </div>
          <Textarea
            id="sd-notes"
            ref={notesRef}
            value={notes}
            maxLength={SYS_DESIGN_NOTES_MAX}
            onChange={(e) => setNotes(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void getFeedback();
              }
            }}
            placeholder="Requirements, rough numbers, your API and data model, the part you'd go deep on, and what you'd trade off."
            className="mt-3 min-h-44 font-[450]"
          />
          <details
            className="mt-3"
            onToggle={(e) => {
              if ((e.currentTarget as HTMLDetailsElement).open) setBoardText(serializeDiagram(board.current?.getDoc() ?? { nodes: [], edges: [] }));
            }}
          >
            <summary className="cursor-pointer text-small text-fg-muted hover:text-fg">What the reviewer reads from your board</summary>
            <pre className="mt-2 max-h-56 overflow-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-caption whitespace-pre-wrap text-fg-muted">
              {boardText}
            </pre>
          </details>
          <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-small text-fg-subtle" aria-live="polite">
              {grading
                ? GRADING_STEPS[gradingStep]
                : reviews
                  ? "Mira reviews your board and notes — about half a minute."
                  : "You'll get a quick check against the key points of each stage."}
            </p>
            <Button onClick={() => void getFeedback()} loading={grading} className="bg-accent-solid hover:bg-accent-solid-hover">
              {feedback ? "Get feedback again" : "Get feedback"}
            </Button>
          </div>
        </div>

        <div ref={feedbackRef} className="scroll-mt-24">
          {feedback && <SysDesignFeedbackPanel feedback={feedback} onUseQuestion={useQuestion} />}
        </div>
      </div>
    </div>
  );
}

function StageScore({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const tone = score >= 0.75 ? "text-success-fg" : score >= 0.5 ? "text-accent" : score >= 0.25 ? "text-warning-fg" : "text-danger-fg";
  return <span className={cn("text-caption font-semibold tabular-nums", tone)}>{pct}</span>;
}

// ───────────────────────────── dictation (browser speech recognition, when available) ─────────────────────────────

interface RecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function Dictate({ onText }: { onText: (text: string) => void }) {
  const supported = React.useSyncExternalStore(
    noopSubscribe,
    () => recognitionCtor() != null,
    () => false,
  );
  const [on, setOn] = React.useState(false);
  const rec = React.useRef<RecognitionLike | null>(null);
  const cb = React.useRef(onText);
  React.useLayoutEffect(() => {
    cb.current = onText;
  });
  React.useEffect(() => () => rec.current?.stop(), []);

  if (!supported) return null;

  const toggle = () => {
    if (on) {
      rec.current?.stop();
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = false;
    r.lang = navigator.language || "en-US";
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) cb.current(res[0].transcript.trim());
      }
    };
    r.onend = () => setOn(false);
    r.onerror = (e) => {
      setOn(false);
      if (e.error === "not-allowed") toast.error("Microphone access is blocked. Allow it in your browser to dictate.");
    };
    rec.current = r;
    try {
      r.start();
      setOn(true);
    } catch {
      setOn(false);
    }
  };

  return (
    <Button size="sm" variant={on ? "secondary" : "ghost"} onClick={toggle} aria-pressed={on}>
      {on ? <Stop className="text-danger-fg" /> : <Mic />}
      {on ? "Stop" : "Dictate"}
    </Button>
  );
}
