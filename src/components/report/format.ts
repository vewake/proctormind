import {
  INTERVIEW_MODES,
  type CodingEvaluation,
  type InterviewMode,
  type ItemKind,
  type ProctorEventType,
  type Readiness,
} from "@/lib/types";

/** Client-safe formatting helpers shared by the report engine, report page and dashboard. */

const ACRONYMS: Record<string, string> = {
  sql: "SQL",
  nosql: "NoSQL",
  dp: "DP",
  os: "OS",
  oop: "OOP",
  dbms: "DBMS",
  dsa: "DSA",
  api: "API",
  "rest-api": "REST APIs",
  "ci-cd": "CI/CD",
  ml: "ML",
  nlp: "NLP",
  aws: "AWS",
  gcp: "GCP",
  cpp: "C++",
  csharp: "C#",
  "html-css": "HTML & CSS",
  graphql: "GraphQL",
  javascript: "JavaScript",
  typescript: "TypeScript",
  nodejs: "Node.js",
  nextjs: "Next.js",
  postgres: "Postgres",
  mongodb: "MongoDB",
};

/** "linked-list" → "Linked list", "sql" → "SQL". */
export function prettyTopic(topic: string): string {
  const key = topic.trim().toLowerCase();
  if (ACRONYMS[key]) return ACRONYMS[key];
  const words = key.replace(/[-_]+/g, " ").split(/\s+/).filter(Boolean);
  const out = words.map((w) => ACRONYMS[w] ?? w).join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Same as prettyTopic but lower-case for use mid-sentence (acronyms kept). */
export function topicInSentence(topic: string): string {
  const key = topic.trim().toLowerCase();
  if (ACRONYMS[key]) return ACRONYMS[key];
  return key
    .replace(/[-_]+/g, " ")
    .split(/\s+/)
    .map((w) => ACRONYMS[w] ?? w)
    .join(" ");
}

export function joinAnd(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  if (xs.length === 2) return `${xs[0]} and ${xs[1]}`;
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

// ───────────────────────────── score bands ─────────────────────────────

export type ScoreTone = "success" | "accent" | "warning" | "danger" | "neutral";

/**
 * THE score colour mapping — ring, readiness badge, bars and item scores all use it. Thresholds match
 * readinessFor() (80 / 65 / 45), so the readiness badge always wears the ring's colour.
 */
export const SCORE_BANDS: { min: number; tone: Exclude<ScoreTone, "neutral">; label: string }[] = [
  { min: 80, tone: "success", label: "Strong" },
  { min: 65, tone: "accent", label: "Good" },
  { min: 45, tone: "warning", label: "Developing" },
  { min: 0, tone: "danger", label: "Needs work" },
];

/** Score band → token tone used by meters, rings and chips. */
export function scoreTone(score: number | null): ScoreTone {
  if (score == null) return "neutral";
  return SCORE_BANDS.find((b) => score >= b.min)?.tone ?? "danger";
}

/** Tailwind classes per tone: fill (bars), track, soft chip background, readable text on the soft chip. */
export const TONE_CLASSES: Record<ScoreTone, { fill: string; track: string; soft: string; text: string; stroke: string }> = {
  success: { fill: "bg-success", track: "bg-success-soft", soft: "bg-success-soft", text: "text-success-fg", stroke: "var(--success)" },
  accent: { fill: "bg-accent", track: "bg-accent-soft", soft: "bg-accent-soft", text: "text-accent", stroke: "var(--accent)" },
  warning: { fill: "bg-warning", track: "bg-warning-soft", soft: "bg-warning-soft", text: "text-warning-fg", stroke: "var(--warning)" },
  danger: { fill: "bg-danger", track: "bg-danger-soft", soft: "bg-danger-soft", text: "text-danger-fg", stroke: "var(--danger)" },
  neutral: { fill: "bg-fg-subtle", track: "bg-surface-3", soft: "bg-surface-2", text: "text-fg-muted", stroke: "var(--fg-subtle)" },
};

export const READINESS_META: Record<Readiness, { label: string; tone: Exclude<ScoreTone, "neutral">; blurb: string }> = {
  ready: { label: "Interview-ready", tone: "success", blurb: "Performing at the level this role expects." },
  almost: { label: "Almost there", tone: "accent", blurb: "Close — a few specific gaps to close." },
  developing: { label: "Developing", tone: "warning", blurb: "Solid foundation, with clear areas to build." },
  not_yet: { label: "Not yet", tone: "danger", blurb: "Build the fundamentals, then come back." },
};

/**
 * Display name of a format for prose. Server-safe (no icon imports) — UI chips use MODE_META[mode].short from
 * components/interview/meta.ts, the one source of mode icons and short labels.
 */
export function modeLabel(mode: InterviewMode): string {
  return INTERVIEW_MODES[mode]?.label ?? String(mode);
}

export const MODE_SHORT = Object.fromEntries(
  (Object.keys(INTERVIEW_MODES) as InterviewMode[]).map((m) => [m, modeLabel(m)]),
) as Record<InterviewMode, string>;

export const KIND_LABEL: Record<ItemKind, string> = {
  coding: "Coding",
  mcq: "Multiple choice",
  conceptual: "Conceptual",
};

export const DIFFICULTY_LABEL: Record<number, string> = {
  1: "Warm-up",
  2: "Easy",
  3: "Medium",
  4: "Hard",
  5: "Expert",
};

export const PROCTOR_LABEL: Record<ProctorEventType, string> = {
  tab_hidden: "Switched tabs",
  window_blur: "Window lost focus",
  paste: "Pasted text",
  fullscreen_exit: "Left full screen",
  face_missing: "Face not visible",
  multiple_faces: "Multiple faces",
  looking_away: "Looked away",
  phone_detected: "Phone visible",
};

/** 2460 → "41 min", 5400 → "1 h 30 min" */
export function formatDuration(sec: number): string {
  const m = Math.max(0, Math.round(sec / 60));
  if (m < 1) return "< 1 min";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** 95 → "1 min 35 s", 40 → "40 s", 3700 → "1 h 2 min" — for per-question times. */
export function formatShortDuration(sec: number | null | undefined): string | null {
  if (sec == null || !Number.isFinite(sec)) return null;
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m >= 10 || r === 0 ? `${Math.round(s / 60)} min` : `${m} min ${r} s`;
  }
  return formatDuration(s);
}

// ───────────────────────────── coding results ─────────────────────────────

function normalizeComplexity(s: string): string {
  return s.replace(/\s+/g, "").replace(/\*\*/g, "^").replace(/²/g, "^2").toLowerCase();
}

export function complexityMatches(measured: string | null, optimal: string | null): boolean {
  if (!measured || !optimal) return false;
  return normalizeComplexity(measured) === normalizeComplexity(optimal);
}

/** consistency 0..1 → a plain phrase ("" when not measured). */
export function consistencyPhrase(c: number | null): string {
  if (c == null) return "";
  if (c >= 0.8) return "clearly explained";
  if (c >= 0.6) return "mostly well explained";
  if (c >= 0.4) return "explanation had gaps";
  return "explanation didn't match your code";
}

/**
 * One line for a coding result. Complexity is only claimed for code that passed at least one test — timing a
 * stub or failing code says nothing about the approach.
 */
export function codingSummary(ev: CodingEvaluation, consistency01: number | null): string {
  const parts: string[] = [];
  if (ev.run.status === "compile_error") parts.push("didn't compile");
  parts.push(`${ev.run.passed}/${ev.run.total} tests passed`);
  const est = ev.complexity?.estimated;
  const measured = ev.run.passed > 0 && est && est !== "unknown" ? est : null;
  const optimal = ev.optimalComplexity || null;
  if (measured && optimal) {
    parts.push(complexityMatches(measured, optimal) ? `optimal ${optimal}` : `${measured}, optimal is ${optimal}`);
  }
  parts.push(consistencyPhrase(consistency01));
  return parts.filter(Boolean).join(" · ");
}

/**
 * Readability of submitted code (0..1), only for code that passed at least one test — a tidy stub isn't
 * quality. Code that fails most tests is capped at 70. Null when nothing qualifies.
 */
export function codeQualityScore(evs: CodingEvaluation[]): number | null {
  const xs = evs
    .filter((ev) => ev.run.passed > 0)
    .map((ev) => Math.min(Math.max(0, Math.min(1, ev.static.score / 100)), ev.correctness >= 0.5 ? 1 : 0.7));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
