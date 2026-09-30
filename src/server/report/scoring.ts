import "server-only";
import type {
  CodingEvaluation,
  InterviewMode,
  ItemEvaluation,
  McqCategory,
  ProctorEventType,
  PracticeReport,
  PublicEvaluation,
  Readiness,
  ReportDimension,
  ReportDimensionKey,
  ReportItem,
  RoleId,
  RunResult,
  TurnAnalysis,
  VoiceMetrics,
} from "@/lib/types";
import type { Interview, InterviewItem, ProctorEventRow, TranscriptTurnRow } from "@/server/db/schema";
import { readEngineState } from "@/server/engine/state";
import { matchRolePreset } from "@/lib/roles";
import { codeQualityScore, codingSummary, complexityMatches, consistencyPhrase } from "@/components/report/format";
import { buildPracticeReport } from "./practice";

export { codeQualityScore, codingSummary, complexityMatches, consistencyPhrase };

/**
 * Deterministic scoring for an interview report. Everything numeric in the report comes from here;
 * the LLM only writes prose around these numbers (see narrative.ts).
 *
 * Scales: every score in `InterviewReport` is 0..100 (overall, dimensions, understanding + components,
 * item score, item consistency, topic accuracy, voice confidence/hesitation, integrity).
 */

// ───────────────────────────── small math helpers ─────────────────────────────

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function weightedMean(pairs: { value: number; weight: number }[]): number | null {
  const w = pairs.reduce((a, p) => a + p.weight, 0);
  if (w <= 0) return null;
  return pairs.reduce((a, p) => a + p.value * p.weight, 0) / w;
}

/** Weighted blend over the components that exist, renormalizing weights. */
function blend(parts: { value: number | null; weight: number }[]): number | null {
  const present = parts.filter((p): p is { value: number; weight: number } => p.value != null);
  return weightedMean(present);
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const to100 = (n: number) => Math.round(clamp01(n) * 100);
const to100OrNull = (n: number | null) => (n == null ? null : to100(n));
const round1 = (n: number) => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ───────────────────────────── labels ─────────────────────────────

export const DIMENSION_LABELS: Record<ReportDimensionKey, string> = {
  correctness: "Correctness",
  efficiency: "Efficiency",
  code_quality: "Code quality",
  understanding: "Understanding",
  communication: "Communication",
  confidence: "Confidence",
  aptitude: "Aptitude",
  fundamentals: "CS fundamentals",
};

export const DIMENSION_ORDER: ReportDimensionKey[] = [
  "understanding",
  "correctness",
  "efficiency",
  "code_quality",
  "communication",
  "confidence",
  "aptitude",
  "fundamentals",
];

const APTITUDE_CATEGORIES: McqCategory[] = ["quantitative", "logical", "verbal"];

/**
 * How the overall score is blended per mode (weights renormalized over measured dimensions).
 * Exported so the report page can explain the blend.
 */
export const OVERALL_WEIGHTS: Record<InterviewMode, Partial<Record<ReportDimensionKey, number>>> = {
  oa: {
    aptitude: 0.2,
    fundamentals: 0.2,
    correctness: 0.2,
    efficiency: 0.08,
    code_quality: 0.05,
    understanding: 0.22,
    communication: 0.05,
  },
  technical: {
    correctness: 0.3,
    efficiency: 0.12,
    code_quality: 0.08,
    understanding: 0.3,
    communication: 0.15,
    confidence: 0.05,
  },
  resume: {
    fundamentals: 0.3,
    understanding: 0.35,
    communication: 0.2,
    confidence: 0.15,
  },
  behavioral: {
    fundamentals: 0.3,
    communication: 0.3,
    understanding: 0.2,
    confidence: 0.2,
  },
  practice: {
    correctness: 0.3,
    fundamentals: 0.2,
    understanding: 0.25,
    efficiency: 0.1,
    code_quality: 0.05,
    communication: 0.1,
  },
};

export function readinessFor(overall: number): Readiness {
  if (overall >= 80) return "ready";
  if (overall >= 65) return "almost";
  if (overall >= 45) return "developing";
  return "not_yet";
}

// Integrity: per-event penalty and per-type cap (points off 100). Kept deliberately gentle — practice tool.
const INTEGRITY_RULES: Record<ProctorEventType, { weight: number; cap: number; note: (n: number) => string }> = {
  tab_hidden: { weight: 4, cap: 24, note: (n) => `Switched away from the tab ${times(n)}.` },
  window_blur: { weight: 2, cap: 12, note: (n) => `The window lost focus ${times(n)}.` },
  paste: { weight: 5, cap: 20, note: (n) => `Pasted into the editor ${times(n)}.` },
  fullscreen_exit: { weight: 3, cap: 12, note: (n) => `Left full screen ${times(n)}.` },
  face_missing: { weight: 4, cap: 20, note: (n) => `No face was visible on camera ${times(n)}.` },
  multiple_faces: { weight: 10, cap: 30, note: (n) => `More than one face appeared on camera ${times(n)}.` },
  looking_away: { weight: 1.5, cap: 12, note: (n) => `Looked away from the screen ${times(n)}.` },
  phone_detected: { weight: 12, cap: 30, note: (n) => `A phone may have been visible ${times(n)}.` },
};

function times(n: number) {
  return n === 1 ? "once" : n === 2 ? "twice" : `${n} times`;
}

// ───────────────────────────── per-item facts ─────────────────────────────

export interface ItemFacts {
  row: InterviewItem;
  title: string;
  topics: string[];
  mcqCategory: McqCategory | null;
  /** counted in aggregates (false only for the final item the session ended on before it was touched) */
  scored: boolean;
  notReached: boolean;
  /** 0..1 */
  score: number;
  candidateTurns: TranscriptTurnRow[];
  /** 0..1 means over analyzed candidate turns on this item */
  consistency: number | null;
  depth: number | null;
  clarity: number | null;
  notes: string[];
  claimedComplexity: string | null;
  coding: CodingEvaluation | null;
  /** seconds on the item: from when it was on screen (never before Begin) to submit / skip */
  timeOnItemSec: number | null;
  /** practice: answered with an item score ≥ SOLVED_AT (a solution seen first caps the score below it) */
  solved: boolean;
}

/** Item score at which a practice item counts as solved (same rule as the engine's practice stats). */
export const SOLVED_AT = 0.7;

/**
 * Notes the live analysis wrote while the candidate was still coding ("the submitted code is an empty stub")
 * describe unfinished code. Once the final submission passes tests they are stale: they must not drag the
 * explanation-vs-code match down or reach the coaching text.
 */
const UNFINISHED_CODE_NOTE =
  /\b(?:empty|stub|stubbed|starter|placeholder|skeleton|boilerplate|unimplemented|not (?:yet )?(?:implemented|written)|no (?:real |actual )?code|(?:has ?n[o']t|have ?n[o']t|did ?n[o']t) (?:yet )?(?:written|implemented|coded)|returns? (?:an? )?(?:empty|nothing|none|null))\b/i;

export function isUnfinishedCodeNote(note: string | null | undefined): boolean {
  return !!note && UNFINISHED_CODE_NOTE.test(note);
}

/** A candidate turn analysed against code that wasn't written yet, on an item whose final code passed tests. */
export function isStaleCodeTurn(turn: TranscriptTurnRow, item: Pick<InterviewItem, "kind" | "evaluation" | "submittedAt">): boolean {
  const ev = item.evaluation;
  if (item.kind !== "coding" || ev?.kind !== "coding" || ev.run.passed === 0) return false;
  if (item.submittedAt && turn.createdAt > item.submittedAt) return false;
  return isUnfinishedCodeNote(turn.analysis?.notes);
}

function analysisOf(t: TranscriptTurnRow): TurnAnalysis | null {
  return t.analysis ?? null;
}

function numbersFrom(turns: TranscriptTurnRow[], key: "consistency" | "depth" | "clarity"): number[] {
  const out: number[] = [];
  for (const t of turns) {
    const v = analysisOf(t)?.[key];
    if (typeof v === "number" && Number.isFinite(v)) out.push(clamp01(v));
  }
  return out;
}

function itemScoreFromEvaluation(ev: ItemEvaluation | null): number | null {
  if (!ev) return null;
  if (ev.kind === "coding") return clamp01(ev.correctness);
  if (ev.kind === "mcq") return ev.correct ? 1 : 0;
  return clamp01(ev.score);
}

function secondsBetween(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null;
  const d = (new Date(b).getTime() - new Date(a).getTime()) / 1000;
  return Number.isFinite(d) ? Math.max(0, d) : null;
}

/** The session's role preset (old rows without role_id fall back to matching the free-text role). */
export function reportRoleId(interview: Pick<Interview, "roleId" | "targetRole">): RoleId {
  return interview.roleId ?? matchRolePreset(interview.targetRole);
}

/** When the clock effectively started: the Begin press when recorded, else the interview's start. */
export function effectiveStart(interview: Interview): string {
  const begun = readEngineState(interview).begunAt;
  return begun && begun > interview.startedAt ? begun : interview.startedAt;
}

/** A single item left open for hours (practice tab left open) shouldn't dominate time stats. */
const MAX_ITEM_SEC = 60 * 60;

export function buildItemFacts(
  interview: Interview,
  items: InterviewItem[],
  turns: TranscriptTurnRow[],
): ItemFacts[] {
  const sorted = [...items].sort((a, b) => a.seq - b.seq);
  const lastSeq = sorted.length ? sorted[sorted.length - 1].seq : -1;
  const clockStart = effectiveStart(interview);
  const practice = interview.mode === "practice";
  return sorted.map((row, i) => {
    const allCandidateTurns = turns.filter((t) => t.itemId === row.id && t.role === "candidate");
    // Turns analysed against code that didn't exist yet keep their clarity/depth, not their code match or notes.
    const candidateTurns = allCandidateTurns.map((t) =>
      isStaleCodeTurn(t, row) && t.analysis ? { ...t, analysis: { ...t.analysis, consistency: null, notes: "" } } : t,
    );
    const ev = row.evaluation ?? null;
    const start = row.startedAt > clockStart ? row.startedAt : clockStart;
    const endIso = row.submittedAt ?? sorted[i + 1]?.startedAt ?? interview.endedAt;
    const elapsed = secondsBetween(start, endIso);
    const mcqSec = ev?.kind === "mcq" && ev.timeSec > 0 ? ev.timeSec : null;
    const timeOnItemSec = mcqSec ?? (elapsed == null ? null : Math.min(MAX_ITEM_SEC, Math.round(elapsed)));
    // The item that was on screen when the session ended, never answered or discussed: not held against them.
    // In practice there's no clock to run out — whatever was still open when they finished isn't counted.
    const untouched = !ev && !row.response && candidateTurns.length === 0;
    const notReached =
      row.status === "skipped" &&
      row.seq === lastSeq &&
      !ev &&
      (practice || (untouched && (timeOnItemSec == null || timeOnItemSec < 60)));
    const scoreFromRow = typeof row.score === "number" && Number.isFinite(row.score) ? clamp01(row.score) : null;
    const score = row.status === "skipped" && !ev ? 0 : (scoreFromRow ?? itemScoreFromEvaluation(ev) ?? 0);
    const notes = candidateTurns
      .map((t) => analysisOf(t)?.notes?.trim() ?? "")
      .filter((n) => n.length > 0);
    const claimed = candidateTurns
      .map((t) => analysisOf(t)?.claimedComplexity ?? null)
      .filter((c): c is string => typeof c === "string" && c.trim().length > 0);
    return {
      row,
      title: row.content.title,
      topics: normalizeTopics(row.content.topics, row.content.kind === "mcq" ? row.content.category : null),
      mcqCategory: row.content.kind === "mcq" ? row.content.category : null,
      scored: !notReached,
      notReached,
      score,
      candidateTurns,
      consistency: mean(numbersFrom(candidateTurns, "consistency")),
      depth: mean(numbersFrom(candidateTurns, "depth")),
      clarity: mean(numbersFrom(candidateTurns, "clarity")),
      notes,
      claimedComplexity: claimed.length ? claimed[claimed.length - 1] : null,
      coding: ev?.kind === "coding" ? ev : null,
      timeOnItemSec,
      solved: ev != null && score >= SOLVED_AT,
    };
  });
}

function normalizeTopics(topics: string[] | undefined, category: McqCategory | null): string[] {
  const out = new Set<string>();
  for (const t of topics ?? []) {
    const k = t.trim().toLowerCase();
    if (k) out.add(k);
  }
  if (out.size === 0 && category) out.add(category);
  return [...out];
}

// ───────────────────────────── item presentation ─────────────────────────────

/** Strip hidden-test I/O: keep only index/hidden/status/timeMs for hidden tests. */
function publicRun(run: RunResult): RunResult {
  return {
    ...run,
    tests: run.tests.map((t) =>
      t.hidden ? { index: t.index, hidden: true, status: t.status, timeMs: t.timeMs } : t,
    ),
  };
}

export function toPublicEvaluation(ev: ItemEvaluation | null): PublicEvaluation | null {
  if (!ev) return null;
  if (ev.kind === "coding") return { ...ev, run: publicRun(ev.run) };
  return ev;
}

function measuredComplexity(ev: CodingEvaluation | null): string | null {
  const est = ev?.complexity?.estimated;
  return est && est !== "unknown" ? est : null;
}

function itemSummary(f: ItemFacts, practice: boolean): string {
  const { row } = f;
  if (f.notReached) {
    return practice ? "Still open when you finished — not counted." : "Not reached before the session ended — not scored.";
  }
  const ev = row.evaluation;
  if (!ev) {
    if (row.kind === "coding" && f.consistency != null) {
      return ["Skipped without submitting", consistencyPhrase(f.consistency)].filter(Boolean).join(" · ");
    }
    return "Skipped — no answer submitted.";
  }
  if (ev.kind === "coding") return codingSummary(ev, f.consistency);
  if (ev.kind === "mcq") {
    const letter = (i: number) => String.fromCharCode(65 + i);
    const time = ev.timeSec > 0 ? ` · ${Math.round(ev.timeSec)} s` : "";
    return ev.correct
      ? `Correct (${letter(ev.answerIndex)})${time}`
      : `Chose ${ev.choiceIndex >= 0 ? letter(ev.choiceIndex) : "nothing"}, answer was ${letter(ev.answerIndex)}${time}`;
  }
  const total = ev.coveredPoints.length + ev.missedPoints.length;
  return total > 0 ? `Covered ${ev.coveredPoints.length} of ${total} key points` : `Scored ${to100(ev.score)}/100`;
}

export function toReportItem(f: ItemFacts, practice = false): ReportItem {
  const ev = f.row.evaluation ?? null;
  return {
    itemId: f.row.id,
    seq: f.row.seq,
    kind: f.row.kind,
    title: f.title,
    difficulty: f.row.difficulty as ReportItem["difficulty"],
    score: to100(f.score),
    status: f.row.status,
    summary: itemSummary(f, practice),
    evaluation: toPublicEvaluation(ev),
    consistency: to100OrNull(f.consistency),
    // a complexity measured on code that passed nothing isn't a claim we make
    measuredComplexity: f.coding && f.coding.run.passed > 0 ? measuredComplexity(f.coding) : null,
    optimalComplexity: f.coding?.optimalComplexity || null,
    personalization: f.row.personalization ?? null,
    assist: f.row.assist ?? null,
    timeSec: f.timeOnItemSec,
  };
}

// ───────────────────────────── voice ─────────────────────────────

export interface VoiceAggregate {
  samples: number;
  avgWpm: number | null;
  fillerPerMin: number | null;
  /** 0..100 */
  avgConfidence: number | null;
  /** 0..100 */
  avgHesitation: number | null;
  totalSpeechSec: number;
  /** 0..1 blended confidence signal: 0.6·confidence + 0.4·(1 − hesitation) */
  composure: number | null;
}

export function aggregateVoice(turns: TranscriptTurnRow[]): VoiceAggregate {
  const voiced = turns
    .filter((t) => t.role === "candidate" && t.voice)
    .map((t) => t.voice as VoiceMetrics)
    .filter((v) => Number.isFinite(v.durationSec) && v.durationSec > 0);
  const weightOf = (v: VoiceMetrics) => Math.max(0.5, v.speechSec > 0 ? v.speechSec : v.durationSec);
  const paced = voiced.filter((v) => v.wordCount >= 3 && v.wordsPerMinute > 0 && v.wordsPerMinute < 400);
  const totalDur = voiced.reduce((a, v) => a + v.durationSec, 0);
  const totalFillers = voiced.reduce((a, v) => a + (v.fillerCount || 0), 0);
  const conf = weightedMean(voiced.map((v) => ({ value: clamp01(v.confidence), weight: weightOf(v) })));
  const hes = weightedMean(voiced.map((v) => ({ value: clamp01(v.hesitation), weight: weightOf(v) })));
  const wpm = weightedMean(paced.map((v) => ({ value: v.wordsPerMinute, weight: weightOf(v) })));
  return {
    samples: voiced.length,
    avgWpm: wpm == null ? null : Math.round(wpm),
    fillerPerMin: totalDur >= 5 ? round1(totalFillers / (totalDur / 60)) : null,
    avgConfidence: to100OrNull(conf),
    avgHesitation: to100OrNull(hes),
    totalSpeechSec: Math.round(voiced.reduce((a, v) => a + (v.speechSec || v.durationSec), 0)),
    composure: conf == null || hes == null ? conf : 0.6 * conf + 0.4 * (1 - hes),
  };
}

/** 0..1: 1 inside the comfortable 110–170 wpm band, linear falloff to 0 at 40 / 260. */
function paceScore(wpm: number): number {
  if (wpm >= 110 && wpm <= 170) return 1;
  if (wpm < 110) return clamp01((wpm - 40) / 70);
  return clamp01((260 - wpm) / 90);
}

/** 0..1: 1 at ≤ 2 fillers/min, 0 at ≥ 12. */
function fillerScore(perMin: number): number {
  return clamp01(1 - (perMin - 2) / 10);
}

// ───────────────────────────── integrity ─────────────────────────────

export function computeIntegrity(events: ProctorEventRow[]) {
  const counts = new Map<ProctorEventType, number>();
  for (const e of events) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  let penalty = 0;
  const notes: string[] = [];
  const list = [...counts.entries()]
    .filter(([type]) => type in INTEGRITY_RULES)
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count);
  for (const { type, count } of list) {
    const rule = INTEGRITY_RULES[type];
    penalty += Math.min(rule.cap, rule.weight * count);
    notes.push(rule.note(count));
  }
  if (list.length === 0) notes.push("No integrity signals were recorded during this session.");
  else notes.push("These signals are automated and approximate — shown for transparency, not as a verdict.");
  return { score: Math.max(0, Math.round(100 - penalty)), events: list, notes };
}

// ───────────────────────────── the full computation ─────────────────────────────

export type UnderstandingPattern =
  | "consistent_strong"
  | "correct_but_unexplained"
  | "explained_but_code_short"
  | "both_developing"
  | "mixed"
  | "code_only"
  | "explanation_only"
  | "insufficient";

export interface ComputedReport {
  durationSec: number;
  overall: number;
  readiness: Readiness;
  understanding: {
    score: number;
    components: { code: number | null; explanation: number | null; voice: number | null };
    explanation: string;
    pattern: UnderstandingPattern;
    /** items that were solved but poorly explained */
    unexplainedItems: string[];
    /** items that were explained well but whose code fell short */
    underdeliveredItems: string[];
  };
  dimensions: ReportDimension[];
  topics: { topic: string; accuracy: number; attempts: number }[];
  items: ReportItem[];
  abilityTrajectory: { seq: number; theta: number }[];
  voice: VoiceAggregate;
  integrity: ReturnType<typeof computeIntegrity>;
  facts: ItemFacts[];
  roleId: RoleId;
  /** untimed practice sessions only */
  practice: PracticeReport | null;
}

export interface ReportInput {
  interview: Interview;
  items: InterviewItem[];
  turns: TranscriptTurnRow[];
  events: ProctorEventRow[];
}

function computeDuration(input: ReportInput): number {
  const { interview, items, turns, events } = input;
  const start = new Date(effectiveStart(interview)).getTime();
  const stamps = [
    ...items.flatMap((i) => [i.startedAt, i.submittedAt]),
    ...turns.map((t) => t.createdAt),
    ...events.map((e) => e.createdAt),
  ]
    .filter((s): s is string => Boolean(s))
    .map((s) => new Date(s).getTime())
    .filter(Number.isFinite);
  const lastActivity = stamps.length ? Math.max(...stamps) : start;
  let end = interview.endedAt ? new Date(interview.endedAt).getTime() : lastActivity;
  // A session left open long after the last interaction shouldn't count the idle tail.
  if (end - lastActivity > 10 * 60_000) end = lastActivity + 60_000;
  return Math.max(0, Math.round((end - start) / 1000));
}

export function computeReport(input: ReportInput): ComputedReport {
  const { interview, turns, events } = input;
  const roleId = reportRoleId(interview);
  const facts = buildItemFacts(interview, input.items, turns);
  const scored = facts.filter((f) => f.scored);

  // ── coding
  const codingItems = scored.filter((f) => f.row.kind === "coding");
  const codingSubmitted = codingItems.filter((f) => f.coding);
  const perItemCorrectness = codingItems.map((f) => (f.coding ? clamp01(f.coding.correctness) : 0));
  const correctness = mean(perItemCorrectness);
  const perItemEfficiency = codingItems.map((f) =>
    f.coding && f.coding.correctness > 0 ? clamp01(f.coding.efficiency) : 0,
  );
  const efficiency = mean(perItemEfficiency);
  const quality = codeQualityScore(codingSubmitted.map((f) => f.coding!));
  const testsPassed = codingSubmitted.reduce((a, f) => a + f.coding!.run.passed, 0);
  const testsTotal = codingSubmitted.reduce((a, f) => a + f.coding!.run.total, 0);
  const skippedCoding = codingItems.length - codingSubmitted.length;

  // ── MCQ / conceptual
  const mcqs = scored.filter((f) => f.row.kind === "mcq");
  const aptitudeMcqs = mcqs.filter((f) => f.mcqCategory && APTITUDE_CATEGORIES.includes(f.mcqCategory));
  const csMcqs = mcqs.filter((f) => !(f.mcqCategory && APTITUDE_CATEGORIES.includes(f.mcqCategory)));
  const conceptual = scored.filter((f) => f.row.kind === "conceptual");
  const aptitude = mean(aptitudeMcqs.map((f) => f.score));
  const fundamentals = mean([...csMcqs.map((f) => f.score), ...conceptual.map((f) => f.score)]);
  const conceptualRubric = mean(conceptual.map((f) => f.score));

  // ── conversation (turns analysed against unfinished code are cleaned in the facts)
  const cleaned = new Map(facts.flatMap((f) => f.candidateTurns).map((t) => [t.id, t] as const));
  const candidateTurns = turns.filter((t) => t.role === "candidate").map((t) => cleaned.get(t.id) ?? t);
  const explainTurns = candidateTurns.filter((t) => {
    const f = facts.find((x) => x.row.id === t.itemId);
    return f ? f.row.kind !== "mcq" : true;
  });
  const consistency = mean(numbersFrom(explainTurns, "consistency"));
  const depth = mean(numbersFrom(explainTurns, "depth"));
  const clarityAll = numbersFrom(candidateTurns, "clarity");
  const clarity = mean(clarityAll);
  const voice = aggregateVoice(turns);

  // ── understanding (code × explanation × voice, 0.4 / 0.4 / 0.2, renormalized)
  const codeSignal = codingItems.length
    ? mean(
        codingItems.map((f) =>
          f.coding ? clamp01(f.coding.correctness) * (0.5 + 0.5 * clamp01(f.coding.efficiency)) : 0,
        ),
      )
    : null;
  const explanationSignal = blend([
    { value: consistency, weight: 0.4 },
    { value: depth, weight: 0.35 },
    { value: conceptualRubric, weight: 0.25 },
  ]);
  const voiceSignal = voice.composure;
  const understanding01 = blend([
    { value: codeSignal, weight: 0.4 },
    { value: explanationSignal, weight: 0.4 },
    { value: voiceSignal, weight: 0.2 },
  ]);

  const unexplainedItems = codingItems
    .filter((f) => f.coding && f.coding.correctness >= 0.7 && f.consistency != null && f.consistency < 0.5)
    .map((f) => f.title);
  const underdeliveredItems = codingItems
    .filter(
      (f) =>
        (f.coding ? f.coding.correctness : 0) < 0.5 &&
        ((f.consistency != null && f.consistency >= 0.7) || (f.depth != null && f.depth >= 0.7)),
    )
    .map((f) => f.title);
  const unexplainedCoding = codingSubmitted.filter((f) => f.consistency == null && f.depth == null).map((f) => f.title);

  const { pattern, text: understandingText } = describeUnderstanding({
    code: codeSignal,
    explanation: explanationSignal,
    voice: voiceSignal,
    score: understanding01,
    unexplainedItems,
    underdeliveredItems,
    silentCodingItems: unexplainedCoding,
    consistency,
    depth,
    conceptualRubric,
  });

  // ── communication: clarity 0.7, pace 0.15, fillers 0.15
  const communication01 = blend([
    { value: clarity, weight: 0.7 },
    { value: voice.avgWpm != null ? paceScore(voice.avgWpm) : null, weight: 0.15 },
    { value: voice.fillerPerMin != null ? fillerScore(voice.fillerPerMin) : null, weight: 0.15 },
  ]);

  // ── dimensions
  const dims: Record<ReportDimensionKey, { score: number | null; detail: string }> = {
    understanding: {
      score: to100OrNull(understanding01),
      detail:
        understanding01 == null
          ? "Not measured — there wasn't enough code, explanation or speech to go on."
          : `Combines how well your code worked (${fmt(codeSignal)}), how well you explained it (${fmt(explanationSignal)}) and how steady you sounded (${fmt(voiceSignal)}).`,
    },
    correctness: {
      score: to100OrNull(correctness),
      detail:
        correctness == null
          ? "Not measured — no coding problems in this session."
          : `Passed ${testsPassed} of ${testsTotal} tests across ${plural(codingSubmitted.length, "submitted problem")}` +
            (skippedCoding > 0 ? `; ${plural(skippedCoding, "problem")} skipped and counted as 0.` : "."),
    },
    efficiency: {
      score: to100OrNull(efficiency),
      detail: efficiency == null ? "Not measured — no coding problems in this session." : efficiencyDetail(codingItems),
    },
    code_quality: {
      score: to100OrNull(quality),
      detail:
        quality == null
          ? codingSubmitted.length
            ? "Not measured — none of the submitted code passed a test yet."
            : "Not measured — no code was submitted."
          : qualityDetail(codingSubmitted.map((f) => f.coding!), quality),
    },
    communication: {
      score: to100OrNull(communication01),
      detail:
        communication01 == null
          ? "Not measured — no spoken answers were captured."
          : [
              clarity != null ? `Clarity averaged ${to100(clarity)}/100 over ${plural(clarityAll.length, "answer")}` : null,
              voice.avgWpm != null ? `pace ${voice.avgWpm} words per minute` : null,
              voice.fillerPerMin != null ? `${voice.fillerPerMin} fillers per minute` : null,
            ]
              .filter(Boolean)
              .join(", ")
              .replace(/^./, (c) => c.toUpperCase()) + ".",
    },
    confidence: {
      score: to100OrNull(voice.composure),
      detail:
        voice.composure == null
          ? "Not measured — no spoken answers were captured."
          : `How sure and steady you sounded across ${plural(voice.samples, "spoken answer")}.`,
    },
    aptitude: {
      score: to100OrNull(aptitude),
      detail:
        aptitude == null
          ? "Not measured — no aptitude questions in this session."
          : `Answered ${aptitudeMcqs.filter(mcqCorrect).length} of ${aptitudeMcqs.length} quantitative, logical and verbal questions correctly.`,
    },
    fundamentals: {
      score: to100OrNull(fundamentals),
      detail:
        fundamentals == null
          ? "Not measured — no CS fundamentals questions in this session."
          : [
              csMcqs.length
                ? `${csMcqs.filter(mcqCorrect).length} of ${csMcqs.length} CS multiple-choice questions correct`
                : null,
              conceptual.length
                ? `${to100(conceptualRubric ?? 0)}/100 on average for covering the key points in ${plural(conceptual.length, "explain-out-loud answer")}`
                : null,
            ]
              .filter(Boolean)
              .join(" and ")
              .replace(/^./, (c) => c.toUpperCase()) + ".",
    },
  };
  // behavioral answers are stories, not CS questions: same measure (key points covered), honest name
  if (interview.mode === "behavioral" && dims.fundamentals.score != null) {
    dims.fundamentals.detail = `${to100(conceptualRubric ?? 0)}/100 on average for covering what interviewers listen for in ${plural(conceptual.length, "story", "stories")}.`;
  }
  const dimensions: ReportDimension[] = DIMENSION_ORDER.map((key) => ({
    key,
    label: interview.mode === "behavioral" && key === "fundamentals" ? "Story structure" : DIMENSION_LABELS[key],
    score: dims[key].score,
    detail: dims[key].detail,
  }));

  // ── overall
  const weights = OVERALL_WEIGHTS[interview.mode] ?? OVERALL_WEIGHTS.technical;
  let overall01 = blend(
    dimensions
      .filter((d) => weights[d.key] != null)
      .map((d) => ({ value: d.score == null ? null : d.score / 100, weight: weights[d.key] ?? 0 })),
  );
  if (overall01 == null) {
    overall01 = mean(dimensions.filter((d) => d.score != null).map((d) => (d.score as number) / 100));
  }
  const overall = overall01 == null ? 0 : to100(overall01);

  // ── topics
  const topicMap = new Map<string, { sum: number; n: number }>();
  for (const f of scored) {
    for (const t of f.topics) {
      const cur = topicMap.get(t) ?? { sum: 0, n: 0 };
      cur.sum += f.score;
      cur.n += 1;
      topicMap.set(t, cur);
    }
  }
  const topics = [...topicMap.entries()]
    .map(([topic, v]) => ({ topic, accuracy: to100(v.sum / v.n), attempts: v.n }))
    .sort((a, b) => b.attempts - a.attempts || a.accuracy - b.accuracy || a.topic.localeCompare(b.topic));

  // ── ability trajectory
  const history = [...(interview.thetaHistory ?? [])]
    .filter((p) => Number.isFinite(p.theta) && Number.isFinite(p.seq))
    .sort((a, b) => a.seq - b.seq)
    .map((p) => ({ seq: p.seq, theta: Math.round(p.theta * 100) / 100 }));
  const abilityTrajectory =
    history.length > 0 ? history : facts.length > 0 ? [{ seq: 0, theta: Math.round(interview.theta * 100) / 100 }] : [];

  return {
    durationSec: computeDuration(input),
    overall,
    readiness: readinessFor(overall),
    understanding: {
      score: understanding01 == null ? 0 : to100(understanding01),
      components: {
        code: to100OrNull(codeSignal),
        explanation: to100OrNull(explanationSignal),
        voice: to100OrNull(voiceSignal),
      },
      explanation: understandingText,
      pattern,
      unexplainedItems,
      underdeliveredItems,
    },
    dimensions,
    topics,
    items: facts.map((f) => toReportItem(f, interview.mode === "practice")),
    abilityTrajectory,
    voice,
    integrity: computeIntegrity(events),
    facts,
    roleId,
    practice: interview.mode === "practice" ? buildPracticeReport(interview, facts, roleId) : null,
  };
}

function mcqCorrect(f: ItemFacts): boolean {
  return f.row.evaluation?.kind === "mcq" ? f.row.evaluation.correct : f.score >= 1;
}

function fmt(n: number | null): string {
  return n == null ? "not measured" : String(to100(n));
}

function efficiencyDetail(coding: ItemFacts[]): string {
  const withBoth = coding.filter(
    (f) => f.coding && f.coding.run.passed > 0 && measuredComplexity(f.coding) && f.coding.optimalComplexity,
  );
  const optimalHits = withBoth.filter((f) => complexityMatches(measuredComplexity(f.coding), f.coding!.optimalComplexity));
  const miss = withBoth.find((f) => !complexityMatches(measuredComplexity(f.coding), f.coding!.optimalComplexity));
  if (withBoth.length === 0) {
    return `Efficiency averaged ${to100(mean(coding.map((f) => (f.coding && f.coding.correctness > 0 ? f.coding.efficiency : 0))) ?? 0)}/100; we couldn't time your solutions on larger inputs.`;
  }
  const base = `Reached the optimal complexity on ${optimalHits.length} of ${plural(withBoth.length, "measured problem")}`;
  return miss
    ? `${base}; ${miss.title} measured ${measuredComplexity(miss.coding)} vs optimal ${miss.coding!.optimalComplexity}.`
    : `${base}.`;
}

function qualityDetail(evs: CodingEvaluation[], quality: number): string {
  const issues = evs.filter((ev) => ev.run.passed > 0).flatMap((ev) => ev.static.issues);
  const base = `Readability and structure averaged ${to100(quality)}/100`;
  if (issues.length === 0) return `${base}, with nothing to tidy up.`;
  return `${base}; ${plural(issues.length, "thing")} to tidy up (e.g. “${issues[0].replace(/\.$/, "")}”).`;
}

function describeUnderstanding(s: {
  code: number | null;
  explanation: number | null;
  voice: number | null;
  score: number | null;
  unexplainedItems: string[];
  underdeliveredItems: string[];
  silentCodingItems: string[];
  consistency: number | null;
  depth: number | null;
  conceptualRubric: number | null;
}): { pattern: UnderstandingPattern; text: string } {
  const { code, explanation, voice } = s;
  const sentences: string[] = [];
  let pattern: UnderstandingPattern;
  const itemsList = (xs: string[]) => (xs.length ? ` (${xs.slice(0, 2).join(", ")})` : "");

  if (s.score == null) {
    return {
      pattern: "insufficient",
      text: "There wasn't enough code, spoken explanation or voice data in this session to measure understanding.",
    };
  }
  if (code != null && explanation != null) {
    if (code >= 0.7 && explanation < 0.5) {
      pattern = "correct_but_unexplained";
      sentences.push(
        `Correct but couldn't explain: your code scored ${to100(code)} while your explanations scored ${to100(explanation)}${itemsList(s.unexplainedItems)} — the submission was stronger than your account of it.`,
      );
    } else if (explanation >= 0.7 && code < 0.5) {
      pattern = "explained_but_code_short";
      sentences.push(
        `Explained well but the code fell short: your reasoning scored ${to100(explanation)} while the code scored ${to100(code)}${itemsList(s.underdeliveredItems)} — the idea was there, the implementation wasn't yet.`,
      );
    } else if (code >= 0.7 && explanation >= 0.7) {
      pattern = "consistent_strong";
      sentences.push(
        `Your code (${to100(code)}) and your explanations (${to100(explanation)}) agree — you understood what you submitted and could say why it works.`,
      );
    } else if (code < 0.5 && explanation < 0.5) {
      pattern = "both_developing";
      sentences.push(
        `Both the code (${to100(code)}) and the explanations (${to100(explanation)}) have room to grow — rebuild the fundamentals of these problem types before speed.`,
      );
    } else {
      pattern = "mixed";
      sentences.push(
        `Code scored ${to100(code)} and explanations ${to100(explanation)} — broadly in line, with gaps on both sides.`,
      );
      if (s.unexplainedItems.length) {
        sentences.push(`On ${s.unexplainedItems.slice(0, 2).join(" and ")} the working code wasn't matched by your explanation.`);
      }
    }
  } else if (code != null) {
    pattern = "code_only";
    sentences.push(
      `This is based on your code alone — you didn't talk through your approach${itemsList(s.silentCodingItems)}. Explaining your thinking out loud next time will make it count.`,
    );
  } else if (explanation != null) {
    pattern = "explanation_only";
    sentences.push(
      (explanation ?? 0) >= 0.7
        ? "Based on how you explained your answers — clear and well reasoned."
        : (explanation ?? 0) >= 0.45
          ? "Based on how you explained your answers — solid in places, with gaps to close."
          : "Based on how you explained your answers — work on covering the key points more fully.",
    );
  } else {
    pattern = "insufficient";
    sentences.push("There wasn't enough in this session to judge understanding — answer a few questions out loud next time.");
  }
  if (voice != null) {
    const strongContent = Math.max(code ?? 0, explanation ?? 0) >= 0.7;
    if (voice < 0.5 && strongContent) {
      sentences.push(`Your delivery (${to100(voice)}) undersold what you knew — you sounded less sure than your answers deserved.`);
    } else if (voice >= 0.7 && (explanation ?? 1) < 0.5) {
      sentences.push(`You sounded confident (${to100(voice)}), which made the gaps in your explanation easier to miss — slow down and check each claim.`);
    }
  }
  return { pattern, text: sentences.join(" ") };
}
