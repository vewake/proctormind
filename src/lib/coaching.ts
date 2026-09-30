/**
 * Coaching types (client-safe): communication drills, resume coach, session replay. Owned by the coaching
 * module (src/server/coaching/**); extend freely, don't rename what the schema references.
 * Also holds the small pure text helpers both sides use (filler words, pitch structure), so the page
 * highlights exactly what the server counted.
 */
import type { InterviewMode, ItemKind, ItemStatus, Language, VoiceMetrics } from "./types";

// ───────────────────────────── drills ─────────────────────────────

export type DrillKind = "pitch" | "rerecord";

/** "Tell me about yourself" target lengths (seconds). */
export const PITCH_TARGETS = [60, 90] as const;
export type PitchTarget = (typeof PITCH_TARGETS)[number];
export const PITCH_PROMPT = "Tell me about yourself.";

/** Accepted recording lengths (seconds). */
export const DRILL_MIN_SEC = 5;
export const DRILL_MAX_SEC = 300;
export const DRILL_MAX_CHARS = 5000;

/** The four beats of a strong pitch, in order. */
export const PITCH_PARTS = [
  { id: "hook", label: "Hook", hint: "Who you are in one line" },
  { id: "present", label: "Present", hint: "What you do now" },
  { id: "past", label: "Past", hint: "One or two highlights, with results" },
  { id: "future", label: "Future", hint: "What you want next, and why this role" },
] as const;
export type PitchPartId = (typeof PITCH_PARTS)[number]["id"];

/** The beats of a strong spoken answer (re-record drill). */
export const ANSWER_PARTS = [
  { id: "direct", label: "Answer first", hint: "Lead with the answer, not the backstory" },
  { id: "reason", label: "Reasoning", hint: "Say why — the trade-off or the mechanism" },
  { id: "example", label: "Example", hint: "Make it concrete: a case, a number, a project" },
  { id: "wrap", label: "Wrap-up", hint: "Close the loop in one sentence" },
] as const;

export interface StructurePart {
  id: string;
  label: string;
  hint: string;
  present: boolean;
}

/** Per-take numbers shown side by side in the re-record comparison. */
export interface DrillTakeStats {
  durationSec: number;
  wordCount: number;
  /** null when the take was typed (no voice data) */
  wpm: number | null;
  fillersPerMin: number | null;
  longPauses: number | null;
  /** 0..100 */
  confidence: number | null;
  /** 0..100 */
  clarity: number;
  /** 0..100 */
  structure: number;
}

export interface DrillComparison {
  before: DrillTakeStats;
  after: DrillTakeStats;
  /** one paragraph: what got better, what didn't */
  verdict: string;
}

/** Feedback on one drill attempt (filled by the server after the attempt is uploaded). */
export interface DrillFeedback {
  /** 0..100 */
  clarity: number;
  /** 0..100 */
  structure: number;
  summary: string;
  tips: string[];
  metrics: VoiceMetrics | null;
  /** which beats the take hit (pitch: hook/present/past/future; answers: answer first/reasoning/example/wrap-up) */
  parts?: StructurePart[];
  wpm?: number | null;
  fillersPerMin?: number | null;
  /** distinct filler words heard, most frequent first */
  fillerWords?: string[];
  /** pitch: the target length in seconds */
  targetSec?: number | null;
  durationSec?: number;
  generatedBy?: "ai" | "template";
  /** re-record: the original answer vs this take */
  comparison?: DrillComparison;
}

/** One stored attempt (drill_attempts row, client-safe). */
export interface DrillAttemptView {
  id: string;
  kind: DrillKind;
  /** pitch: target seconds ("60" / "90"); rerecord: the transcript turn id */
  ref: string | null;
  prompt: string;
  transcript: string;
  durationSec: number;
  voice: VoiceMetrics | null;
  feedback: DrillFeedback | null;
  createdAt: string;
}

/** POST /api/drills */
export interface DrillSubmitRequest {
  kind: DrillKind;
  /** pitch: "60" | "90"; rerecord: the transcript turn id being re-answered */
  ref: string;
  transcript: string;
  durationSec: number;
  /** null when typed instead of spoken */
  voice: VoiceMetrics | null;
}
export interface DrillSubmitResponse {
  attempt: DrillAttemptView;
}
/** GET /api/drills?kind=pitch|rerecord[&ref=] */
export interface DrillListResponse {
  attempts: DrillAttemptView[];
}

/** A past spoken (or typed) answer from one of the user's sessions — the re-record drill's source. */
export interface PastAnswer {
  turnId: string;
  interviewId: string;
  mode: InterviewMode;
  itemId: string | null;
  itemTitle: string | null;
  /** what the interviewer asked just before (or the question prompt) */
  question: string;
  answer: string;
  voice: VoiceMetrics | null;
  createdAt: string;
  /** how many re-takes already exist */
  retakes: number;
}

// ───────────────────────────── resume coach ─────────────────────────────

/** Resume coach output, cached per resume version. */
export interface ResumeReview {
  bullets: {
    /** where the bullet lives, e.g. "experience.0.highlights.2" */
    path: string;
    original: string;
    rewrite: string;
    why: string;
    /** questions an interviewer is likely to ask about this line */
    likelyQuestions: string[];
    /** display group, e.g. "Software Engineer · Acme" or "Project · RideShare" */
    section?: string;
    /** project or company name (story-bank anchor) */
    anchor?: string | null;
    /** short plain-language issues found in the original, e.g. "No numbers" */
    issues?: string[];
  }[];
  summary: string;
  /** overall, resume-wide suggestions */
  tips?: string[];
  generatedBy?: "ai" | "template";
}

/** GET/POST /api/resume-coach */
export interface ResumeCoachResponse {
  hasResume: boolean;
  review: ResumeReview | null;
  /** when the cached review was made */
  createdAt: string | null;
  /** the resume changed since the review was made */
  stale: boolean;
  /** a better (AI) review could be generated now */
  canUpgrade: boolean;
}

// ───────────────────────────── session replay ─────────────────────────────

export interface ReplayItem {
  id: string;
  /** 1-based position in the session (display number) */
  seq: number;
  kind: ItemKind;
  title: string;
  status: ItemStatus;
  /** ms from the session start */
  startMs: number;
  endMs: number;
  /** plain-text excerpt of the question */
  prompt: string;
  language: Language | null;
  /** conceptual: the written answer; mcq: options + choice (+ correct one once results are shown) */
  answer:
    | { kind: "conceptual"; text: string }
    | { kind: "mcq"; options: string[]; choiceIndex: number | null; answerIndex: number | null }
    | null;
  /** e.g. "13/13 tests passed" — null while results are hidden */
  result: string | null;
  /** 0..100, null while hidden / not scored */
  score: number | null;
  hints: number;
  solutionViewed: boolean;
}

export interface ReplayTurn {
  id: string;
  /** ms from the session start */
  t: number;
  role: "interviewer" | "candidate";
  text: string;
  itemId: string | null;
  voice: { wpm: number; fillers: number } | null;
}

export type ReplayFrameSource = "start" | "snapshot" | "run" | "submit" | "final";

/** One editor state on the timeline. */
export interface ReplayFrame {
  id: string;
  itemId: string;
  t: number;
  language: Language;
  code: string;
  source: ReplayFrameSource;
  label: string;
}

export interface ReplayMarker {
  id: string;
  t: number;
  itemId: string;
  kind: "run" | "submit";
  label: string;
  tone: "success" | "danger" | "neutral";
}

export type ReplayMomentKind = "silence" | "complexity" | "clarifying" | "first_green" | "hint" | "solution" | "skipped";

export interface ReplayMoment {
  id: string;
  t: number;
  itemId: string | null;
  kind: ReplayMomentKind;
  tone: "good" | "warn" | "info";
  title: string;
  detail: string;
}

export interface ReplayView {
  interviewId: string;
  mode: InterviewMode;
  status: "active" | "completed" | "abandoned";
  targetRole: string;
  /** ISO time of t = 0 */
  startedAt: string;
  durationMs: number;
  /** scores / test counts are shown (finished sessions and practice) */
  showResults: boolean;
  /** editor snapshots were recorded (otherwise code comes from runs and the final draft only) */
  hasSnapshots: boolean;
  items: ReplayItem[];
  turns: ReplayTurn[];
  frames: ReplayFrame[];
  markers: ReplayMarker[];
  moments: ReplayMoment[];
}

// ───────────────────────────── shared text helpers (pure) ─────────────────────────────

const FILLER_TOKENS = new Set(["uh", "um", "uhm", "umm", "uhh", "er", "erm", "ah", "hmm", "mm"]);
const FILLER_PHRASES = ["you know", "i mean", "kind of", "sort of"];
const LIKE_NOT_AFTER = new Set(["would", "i'd", "you'd", "we'd", "they'd", "looks", "look", "looked", "feel", "feels", "felt", "something", "seems", "more", "less", "just", "not", "don't", "didn't"]);

export function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w));
}

/**
 * Filler words in a transcript: uh/um/er…, "basically", "actually" (sentence-initial), discourse "like"
 * (after a comma or at the start of a clause) and "you know" / "I mean" / "kind of" / "sort of".
 * Returns counts per filler, most frequent first.
 */
export function findFillers(text: string): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  const add = (w: string) => counts.set(w, (counts.get(w) ?? 0) + 1);
  const raw = wordsOf(text);
  const w = raw.map((x) => x.toLowerCase().replace(/[^a-z']/g, ""));
  for (let i = 0; i < w.length; i++) {
    const cur = w[i];
    const prev = i > 0 ? w[i - 1] : "";
    const prevRaw = i > 0 ? raw[i - 1] : "";
    const clauseStart = i === 0 || /[,.;!?]$/.test(prevRaw);
    if (FILLER_TOKENS.has(cur)) add(cur);
    else if (cur === "basically") add("basically");
    else if (cur === "actually" && clauseStart) add("actually");
    else if (cur === "like" && !LIKE_NOT_AFTER.has(prev) && (clauseStart || /,$/.test(raw[i]) || FILLER_TOKENS.has(prev))) add("like");
  }
  const lower = ` ${w.join(" ")} `;
  for (const p of FILLER_PHRASES) {
    const n = lower.split(` ${p} `).length - 1;
    if (n > 0) counts.set(p, n);
  }
  return [...counts.entries()].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count);
}

export function countFillerWords(text: string): number {
  return findFillers(text).reduce((a, f) => a + f.count, 0);
}

/** Regex that matches the filler words/phrases found in `text` (for highlighting); null when none. */
export function fillerPattern(words: string[]): RegExp | null {
  if (!words.length) return null;
  const alts = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
  return new RegExp(`\\b(${alts.join("|")})\\b`, "gi");
}

/** 0..1 → 0..100 (rounded); null stays null. */
export function toPct(x: number | null | undefined): number | null {
  return x == null || !Number.isFinite(x) ? null : Math.round(Math.min(1, Math.max(0, x)) * 100);
}

/** "1:05" */
export function formatSec(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Stats of one take, from its transcript + (optional) voice metrics + scores. */
export function takeStats(
  transcript: string,
  durationSec: number,
  voice: VoiceMetrics | null,
  scores: { clarity: number; structure: number },
): DrillTakeStats {
  const words = wordsOf(transcript).length;
  const minutes = Math.max(durationSec, 1) / 60;
  const fillers = voice ? Math.max(voice.fillerCount, countFillerWords(transcript)) : countFillerWords(transcript);
  return {
    durationSec: Math.round(durationSec),
    wordCount: words,
    wpm: voice ? Math.round(voice.wordsPerMinute) : null,
    fillersPerMin: voice ? Math.round((fillers / minutes) * 10) / 10 : null,
    longPauses: voice ? voice.longPauseCount : null,
    confidence: voice ? toPct(voice.confidence) : null,
    clarity: scores.clarity,
    structure: scores.structure,
  };
}
