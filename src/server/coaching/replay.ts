import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db";
import { getOwnedInterview } from "../queries";
import type {
  ReplayFrame,
  ReplayItem,
  ReplayMarker,
  ReplayMoment,
  ReplayTurn,
  ReplayView,
} from "@/lib/coaching";
import type { CodingEvaluation, ComplexityClass, ItemEvaluation, Language, RunResult } from "@/lib/types";
import type { InterviewItem } from "../db/schema";

/*
 * Session replay: everything that happened in one interview on a single clock (ms from the first event),
 * plus auto-annotated moments computed deterministically:
 *   silence      gaps > SILENCE_MS between candidate activity (speech, code changes, runs, submits)
 *   complexity   what they said the complexity was vs what the submitted code measured
 *   clarifying   a real question early in an item (before the first run, within the first minutes)
 *   first_green  first run where every sample test passed
 *   hint/solution  practice help revealed;  skipped  questions they skipped
 * Proctoring events are never loaded. Hidden tests never leave the server (runs are summarised).
 * Scores and test counts of submitted items are withheld while a mock (non-practice) session is still active.
 */

const SILENCE_MS = 40_000;
/** right after a question appears, reading it quietly is expected: only longer gaps count */
const READING_MS = 90_000;
const MAX_SILENCES = 6;
/** a clarifying question counts when it comes within this long of the item's start … */
const CLARIFY_WINDOW_MS = 4 * 60_000;
/** … and isn't one of these (talk about the session, not the problem) */
const META_QUESTION =
  /\b(hear me|there\?|repeat|say that again|explain the question|explain it again|skip|move on|next (one|question)|end (the|this)|how much time|time left|are you (still )?there|can you see|is it working|ready|how are you|hello|hi mira)\b/i;
/** … and is about the problem itself (inputs, limits, edge cases, expectations) */
const CLARIFY_CUE =
  /\b(input|output|constraint|assume|negative|empty|duplicate|sorted|size|range|edge|null|none|zero|return|allowed|limit|format|case|order|unique|memory|large|many|bound|valid|invalid|overflow|integer|string|array|list|characters?|space|time complexity|should i|can i|what if|does it|is it|are the|will there)\b/i;
const QUESTION_START =
  /^(so,?\s+)?(can|could|should|would|will|is|are|do|does|did|what|how|which|when|where|who|why|may|am i|are there|is there)\b/i;

const iso = (s: string) => Date.parse(s);

function plain(md: string, max = 320): string {
  const text = md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[*_#>|]/g, "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
}

/** Canonical complexity class of a spoken/written claim ("O of n", "linear", "O(n log n)") — null if unclear. */
export function complexityClass(raw: string | null | undefined): Exclude<ComplexityClass, "unknown"> | null {
  if (!raw) return null;
  let s = raw.toLowerCase().replace(/\bbig\s*o\b/g, "o").replace(/\bo\s+of\b/g, "o(");
  s = s.replace(/²/g, "^2").replace(/³/g, "^3").replace(/\*\*/g, "^");
  if (/n\s*log\s*n|linearithmic|n\s*\*\s*log/.test(s)) return "O(n log n)";
  if (/2\s*\^\s*n|exponential/.test(s)) return "O(2^n)";
  if (/n\s*\^\s*3|cubic|n\s*cubed/.test(s)) return "O(n^3)";
  if (/n\s*\^\s*2|quadratic|n\s*squared|n\s*\*\s*n|n\s*times\s*n/.test(s)) return "O(n^2)";
  if (/log\s*n|logarithmic/.test(s)) return "O(log n)";
  if (/o\s*\(\s*1\s*\)|constant/.test(s)) return "O(1)";
  if (/o\s*\(\s*[nmvek](\s*\+\s*[nmvek])*\s*\)|linear|o\s*\(\s*n/.test(s)) return "O(n)";
  return null;
}

function runLabel(kind: "run" | "submit", r: RunResult, showResults: boolean): { label: string; tone: ReplayMarker["tone"] } {
  const custom = r.total === 1 && r.tests.length === 1 && r.tests[0].expected === "";
  if (kind === "submit" && !showResults) return { label: "Submitted", tone: "neutral" };
  if (r.status === "compile_error") return { label: kind === "submit" ? "Submitted · didn't compile" : "Run · didn't compile", tone: "danger" };
  if (custom) return { label: "Ran with custom input", tone: "neutral" };
  const all = r.total > 0 && r.passed === r.total;
  const what = kind === "submit" ? "Submitted" : "Ran samples";
  return { label: `${what} · ${r.passed}/${r.total} passed`, tone: all ? "success" : r.passed === 0 ? "danger" : "neutral" };
}

function itemResult(ev: ItemEvaluation | null): { result: string | null; score: number | null } {
  if (!ev) return { result: null, score: null };
  if (ev.kind === "coding") return { result: `${ev.run.passed}/${ev.run.total} tests passed`, score: Math.round(ev.correctness * 100) };
  if (ev.kind === "mcq") return { result: ev.correct ? "Correct" : "Incorrect", score: ev.correct ? 100 : 0 };
  return { result: `${Math.round(ev.score * 100)}% of the key points`, score: Math.round(ev.score * 100) };
}

function titleOf(item: InterviewItem, n: number): string {
  return item.content.title || `Question ${n}`;
}

/** The whole replay for an interview the user owns (404 otherwise). */
export function getReplay(userId: string, interviewId: string): ReplayView {
  const interview = getOwnedInterview(userId, interviewId);
  const showResults = interview.status !== "active" || interview.mode === "practice";

  const items = db
    .select()
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.interviewId, interview.id))
    .orderBy(asc(schema.interviewItems.seq))
    .all();
  const turnRows = db
    .select()
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, interview.id))
    .orderBy(asc(schema.transcriptTurns.createdAt))
    .all();
  const runs = db
    .select()
    .from(schema.codeRuns)
    .where(eq(schema.codeRuns.interviewId, interview.id))
    .orderBy(asc(schema.codeRuns.createdAt))
    .all();
  const itemIds = items.map((i) => i.id);
  const snapshots = itemIds.length
    ? db
        .select()
        .from(schema.codeSnapshots)
        .where(inArray(schema.codeSnapshots.itemId, itemIds))
        .orderBy(asc(schema.codeSnapshots.createdAt))
        .all()
        .filter((s) => s.interviewId === interview.id)
    : [];

  // ── the clock: t = 0 at the first conversational event (the room's "Begin"), else the recorded start
  const eventTimes = [
    ...turnRows.map((t) => iso(t.createdAt)),
    ...runs.map((r) => iso(r.createdAt)),
    ...snapshots.map((s) => iso(s.createdAt)),
    ...items.flatMap((i) => (i.submittedAt ? [iso(i.submittedAt)] : [])),
  ].filter(Number.isFinite);
  const t0 = turnRows.length ? Math.min(...eventTimes) : iso(interview.startedAt);
  const lastEvent = eventTimes.length ? Math.max(...eventTimes) : t0;
  const ended = interview.endedAt ? iso(interview.endedAt) : null;
  // a session finalized long after the last event (timed out overnight) ends at its last event
  const end = ended && ended >= lastEvent && ended - lastEvent < 120_000 ? ended : lastEvent;
  const durationMs = Math.max(1000, end - t0);
  const at = (s: string) => Math.min(durationMs, Math.max(0, iso(s) - t0));

  // ── items and their time ranges
  const starts = items.map((i) => at(i.startedAt));
  const replayItems: ReplayItem[] = items.map((it, idx) => {
    const startMs = idx === 0 ? 0 : Math.max(starts[idx], starts[idx - 1]);
    const endMs = idx + 1 < items.length ? Math.max(startMs, starts[idx + 1]) : durationMs;
    const ev = showResults ? it.evaluation : null;
    const { result, score } = itemResult(ev);
    const assist = it.assist;
    let answer: ReplayItem["answer"] = null;
    const content = it.content;
    const resp = it.response ?? it.draft;
    if (content.kind === "conceptual") {
      answer = { kind: "conceptual", text: resp?.kind === "conceptual" ? resp.text : "" };
    } else if (content.kind === "mcq") {
      answer = {
        kind: "mcq",
        options: content.options,
        choiceIndex: resp?.kind === "mcq" ? resp.choiceIndex : null,
        answerIndex: ev?.kind === "mcq" ? ev.answerIndex : null,
      };
    }
    return {
      id: it.id,
      seq: idx + 1,
      kind: it.kind,
      title: titleOf(it, idx + 1),
      status: it.status,
      startMs,
      endMs,
      prompt: plain(content.kind === "coding" ? content.statement : content.prompt),
      language: null,
      answer,
      result,
      score,
      hints: assist?.hints.length ?? 0,
      solutionViewed: Boolean(assist?.solution || assist?.keyPoints),
    };
  });
  const itemById = new Map(replayItems.map((i) => [i.id, i]));
  const rowById = new Map(items.map((i) => [i.id, i]));

  // ── transcript (interviewer + candidate only; system rows feed markers/moments)
  const turns: ReplayTurn[] = turnRows
    .filter((t) => t.role === "interviewer" || t.role === "candidate")
    .map((t) => ({
      id: t.id,
      t: at(t.createdAt),
      role: t.role as "interviewer" | "candidate",
      text: t.text,
      itemId: t.itemId,
      voice: t.voice ? { wpm: Math.round(t.voice.wordsPerMinute), fillers: t.voice.fillerCount } : null,
    }));

  // ── code frames + run markers
  const frames: ReplayFrame[] = [];
  const markers: ReplayMarker[] = [];
  const lastCode = new Map<string, string>();
  const pushFrame = (f: ReplayFrame) => {
    if (lastCode.get(f.itemId) === f.code) return;
    lastCode.set(f.itemId, f.code);
    frames.push(f);
  };
  for (const it of items) {
    if (it.kind !== "coding" || it.content.kind !== "coding") continue;
    const own = [
      ...snapshots.filter((s) => s.itemId === it.id).map((s) => ({ t: at(s.createdAt), lang: s.language })),
      ...runs.filter((r) => r.itemId === it.id).map((r) => ({ t: at(r.createdAt), lang: r.language })),
    ].sort((a, b) => a.t - b.t);
    const final = it.response?.kind === "coding" ? it.response : it.draft?.kind === "coding" ? it.draft : null;
    const lang: Language = own[0]?.lang ?? final?.language ?? interview.language;
    const ri = itemById.get(it.id)!;
    ri.language = final?.language ?? own[own.length - 1]?.lang ?? lang;
    const starter = it.content.starterCode[lang] ?? "";
    pushFrame({ id: `${it.id}:start`, itemId: it.id, t: ri.startMs, language: lang, code: starter, source: "start", label: "Starter code" });
  }
  // interleave snapshots and runs per item in time order
  const codeEvents = [
    ...snapshots.map((s) => ({ kind: "snapshot" as const, t: at(s.createdAt), row: s })),
    ...runs.map((r) => ({ kind: r.kind, t: at(r.createdAt), row: r })),
  ].sort((a, b) => a.t - b.t);
  for (const e of codeEvents) {
    if (!rowById.has(e.row.itemId)) continue;
    if (e.kind === "snapshot") {
      pushFrame({ id: e.row.id, itemId: e.row.itemId, t: e.t, language: e.row.language, code: e.row.code, source: "snapshot", label: "Editing" });
      continue;
    }
    const run = e.row as (typeof runs)[number];
    const { label, tone } = runLabel(run.kind, run.result, showResults);
    markers.push({ id: run.id, t: e.t, itemId: run.itemId, kind: run.kind, label, tone });
    pushFrame({ id: `${run.id}:code`, itemId: run.itemId, t: e.t, language: run.language, code: run.code, source: run.kind, label });
  }
  // the final draft / answer (covers sessions recorded before snapshots existed)
  for (const it of items) {
    if (it.kind !== "coding") continue;
    const final = it.response?.kind === "coding" ? it.response : it.draft?.kind === "coding" ? it.draft : null;
    if (!final) continue;
    const ri = itemById.get(it.id)!;
    const t = it.submittedAt ? at(it.submittedAt) : Math.max(ri.startMs, ri.endMs - 1);
    pushFrame({
      id: `${it.id}:final`,
      itemId: it.id,
      t,
      language: final.language,
      code: final.code,
      source: "final",
      label: it.status === "submitted" ? "Submitted code" : it.status === "skipped" ? "Code when skipped" : "Latest saved code",
    });
  }
  frames.sort((a, b) => a.t - b.t);

  const moments = buildMoments({ items, replayItems, turnRows, runs, snapshots, frames, turns, at, durationMs, showResults });

  return {
    interviewId: interview.id,
    mode: interview.mode,
    status: interview.status,
    targetRole: interview.targetRole,
    startedAt: new Date(t0).toISOString(),
    durationMs,
    showResults,
    hasSnapshots: snapshots.length > 0,
    items: replayItems,
    turns,
    frames,
    markers,
    moments,
  };
}

// ───────────────────────────── moments ─────────────────────────────

interface MomentInput {
  items: InterviewItem[];
  replayItems: ReplayItem[];
  turnRows: (typeof schema.transcriptTurns.$inferSelect)[];
  runs: (typeof schema.codeRuns.$inferSelect)[];
  snapshots: (typeof schema.codeSnapshots.$inferSelect)[];
  frames: ReplayFrame[];
  turns: ReplayTurn[];
  at: (s: string) => number;
  durationMs: number;
  showResults: boolean;
}

function buildMoments(m: MomentInput): ReplayMoment[] {
  const out: ReplayMoment[] = [];
  const itemAt = (t: number) => {
    let cur: ReplayItem | null = null;
    for (const it of m.replayItems) if (it.startMs <= t) cur = it;
    return cur;
  };

  // ── long silences between candidate activity (a spoken turn covers its own duration)
  const spokeSec = new Map(m.turnRows.map((r) => [r.id, r.voice?.durationSec ?? 0]));
  const activity: { t: number; start: boolean }[] = [
    ...m.turns
      .filter((t) => t.role === "candidate")
      .flatMap((t) => [Math.max(0, t.t - (spokeSec.get(t.id) ?? 0) * 1000), t.t]),
    ...m.frames.filter((f) => f.source === "snapshot").map((f) => f.t),
    ...m.runs.map((r) => m.at(r.createdAt)),
    ...m.items.flatMap((i) => (i.submittedAt ? [m.at(i.submittedAt)] : [])),
  ]
    .map((t) => ({ t, start: false }))
    .concat(m.replayItems.map((i) => ({ t: i.startMs, start: true })))
    .sort((a, b) => a.t - b.t || Number(b.start) - Number(a.start));
  const silences: { from: number; to: number }[] = [];
  const closedAt = new Map(m.items.flatMap((i) => (i.submittedAt ? [[i.id, m.at(i.submittedAt)] as const] : [])));
  const quiet = (from: { t: number; start: boolean }, to: number) => {
    if (to - from.t <= (from.start ? READING_MS : SILENCE_MS)) return;
    // nothing open to work on (the last question was already answered): waiting isn't a silence
    const it = itemAt(from.t);
    const closed = it ? closedAt.get(it.id) : undefined;
    if (closed != null && closed <= from.t + 1000) return;
    silences.push({ from: from.t, to });
  };
  for (let i = 1; i < activity.length; i++) quiet(activity[i - 1], activity[i].t);
  if (activity.length) quiet(activity[activity.length - 1], m.durationMs);
  const snapItems = new Set(m.snapshots.map((s) => s.itemId));
  for (const s of silences.sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, MAX_SILENCES)) {
    const it = itemAt(s.from);
    const typing = it?.kind === "coding" && snapItems.has(it.id);
    const what = it?.kind === "coding" ? (typing ? "talking or typing" : "talking or running code") : "talking";
    out.push({
      id: `silence:${s.from}`,
      t: s.from,
      itemId: it?.id ?? null,
      kind: "silence",
      tone: "warn",
      title: "Long quiet stretch",
      detail: `No ${what} for ${duration(s.to - s.from)}. Thinking out loud keeps the interviewer with you.`,
    });
  }

  // ── complexity claims vs what the code measured
  if (m.showResults) {
    for (const row of m.items) {
      const ev = row.evaluation?.kind === "coding" ? (row.evaluation as CodingEvaluation) : null;
      const measured = ev && ev.run.passed > 0 && ev.complexity?.estimated !== "unknown" ? ev.complexity?.estimated ?? null : null;
      if (!measured) continue;
      const optimal = complexityClass(ev?.optimalComplexity);
      const seen = new Set<string>();
      for (const t of m.turnRows) {
        if (t.itemId !== row.id || t.role !== "candidate") continue;
        const claimed = complexityClass(t.analysis?.claimedComplexity);
        if (!claimed || seen.has(claimed)) continue;
        seen.add(claimed);
        const ok = claimed === measured;
        out.push({
          id: `complexity:${t.id}`,
          t: m.at(t.createdAt),
          itemId: row.id,
          kind: "complexity",
          tone: ok ? "good" : "warn",
          title: ok ? "Complexity claim held up" : "Complexity claim didn't match",
          detail: ok
            ? `You said ${claimed}; your submitted code measured ${measured}${optimal && optimal !== measured ? ` (best possible is ${optimal})` : ""}.`
            : `You said ${claimed}, but your submitted code measured ${measured}${optimal ? `; the best possible is ${optimal}` : ""}.`,
        });
      }
    }
  }

  // ── a good clarifying question early in an item
  for (const it of m.replayItems) {
    const firstRun = m.runs.filter((r) => r.itemId === it.id).map((r) => m.at(r.createdAt))[0] ?? Infinity;
    const q = m.turns.find((t) => {
      if (t.role !== "candidate" || t.itemId !== it.id) return false;
      if (t.t - it.startMs > CLARIFY_WINDOW_MS || t.t > firstRun) return false;
      const text = t.text.trim();
      const words = text.split(/\s+/).length;
      if (words < 5 || META_QUESTION.test(text) || !CLARIFY_CUE.test(text)) return false;
      return /\?/.test(text) || QUESTION_START.test(text);
    });
    if (q) {
      out.push({
        id: `clarify:${q.id}`,
        t: q.t,
        itemId: it.id,
        kind: "clarifying",
        tone: "good",
        title: "Good clarifying question",
        detail: `Asking before you build shows judgement: "${q.text.length > 120 ? `${q.text.slice(0, 117)}…` : q.text}"`,
      });
    }
  }

  // ── first green run per item
  for (const it of m.replayItems) {
    const green = m.runs.find((r) => {
      if (r.itemId !== it.id || (r.kind === "submit" && !m.showResults)) return false;
      const res = r.result;
      const custom = res.total === 1 && res.tests.length === 1 && res.tests[0].expected === "";
      return !custom && res.total > 0 && res.passed === res.total;
    });
    if (green) {
      const res = green.result;
      out.push({
        id: `green:${green.id}`,
        t: m.at(green.createdAt),
        itemId: it.id,
        kind: "first_green",
        tone: "good",
        title: "First green run",
        detail: `${green.kind === "submit" ? "All tests" : "All sample tests"} passed (${res.passed}/${res.total}).`,
      });
    }
  }

  // ── practice help (hints / solution), from the transcript's system rows
  const helpRows = m.turnRows.filter((t) => t.trigger === "assist_revealed" && t.role === "system");
  const helped = new Set<string>();
  for (const t of helpRows) {
    const solution = /solution|answer|key points/i.test(t.text);
    if (t.itemId) helped.add(t.itemId);
    out.push({
      id: `help:${t.id}`,
      t: m.at(t.createdAt),
      itemId: t.itemId,
      kind: solution ? "solution" : "hint",
      tone: "info",
      title: solution ? "Solution revealed" : "Hint revealed",
      detail: solution ? "You looked at the solution here." : "You asked for a hint here.",
    });
  }
  for (const it of m.replayItems) {
    if (helped.has(it.id) || (!it.hints && !it.solutionViewed)) continue;
    out.push({
      id: `help:${it.id}`,
      t: Math.max(it.startMs, it.endMs - 1),
      itemId: it.id,
      kind: it.solutionViewed ? "solution" : "hint",
      tone: "info",
      title: it.solutionViewed ? "Solution revealed" : `${it.hints} hint${it.hints === 1 ? "" : "s"} used`,
      detail: it.solutionViewed ? "You looked at the solution on this question." : "You used hints on this question.",
    });
  }

  // ── skipped questions
  for (const row of m.items) {
    if (row.status !== "skipped") continue;
    const it = m.replayItems.find((r) => r.id === row.id)!;
    out.push({
      id: `skip:${row.id}`,
      t: row.submittedAt ? m.at(row.submittedAt) : Math.max(it.startMs, it.endMs - 1),
      itemId: row.id,
      kind: "skipped",
      tone: "warn",
      title: "Skipped",
      detail: `You moved on from "${it.title}" without submitting.`,
    });
  }

  return out.sort((a, b) => a.t - b.t);
}
