/**
 * Shapes for "what you have left today" (GET /api/usage, <UsageMeter/>, <UsageInline/>) and the owner dashboard
 * (/admin, GET /api/admin/stats). Types only — safe to import from client components with `import type`.
 */
import type { InterviewMode, RoleId } from "@/lib/types";

// ───────────────────────────── per user ─────────────────────────────

/** coding = verified coding problems · questions = quiz / spoken questions and written feedback ·
 *  speaking = Mira's voice · listening = speech recognition · sessions = new sessions started */
export type UsageKind = "coding" | "questions" | "speaking" | "listening" | "sessions";

export interface UsageRow {
  kind: UsageKind;
  /** short title, e.g. "Fresh coding problems" */
  label: string;
  /** for sentences: "7 of 25 {noun} left today" */
  noun: string;
  /** remaining today, in display units (whole numbers; minutes are rounded down) */
  left: number;
  /** the daily allowance in display units */
  limit: number;
  /** display units are an estimate (voice minutes) */
  approx: boolean;
  /** when the current daily window ends (ISO); null when nothing has been used yet */
  resetsAt: string | null;
  /** what happens while it's used up, as a clause for "Until it resets, {after}." */
  after: string;
}

export interface UsageView {
  /** only the allowances that apply on this server (no voice rows when cloud voice is off, …) */
  rows: UsageRow[];
  /** ISO time the numbers were read — also the "now" for reset phrases, so server and client render alike */
  at: string;
}

// ───────────────────────────── owner dashboard ─────────────────────────────

export type AdminLimitKey = "ttsChars" | "sttSeconds" | "genCoding" | "genOther" | "sessions";

/** One process-wide daily cap (in-memory: counts start again when the server restarts). */
export interface AdminLimit {
  key: AdminLimitKey;
  label: string;
  /** raw units */
  used: number;
  limit: number;
  /** raw unit noun, e.g. "characters" */
  unit: string;
  /** the same amounts in friendlier units (voice → minutes), when that helps */
  approx: { used: number; limit: number; unit: string } | null;
  /** when the current window ends (ISO); null = unused since the server started or the window expired */
  resetsAt: string | null;
  /** people who have used their whole personal allowance of this today */
  atPersonalCap: number;
}

export interface AdminBreakdownRow<K extends string> {
  key: K;
  started: number;
  completed: number;
}

export interface AdminPeriod {
  days: number;
  signups: number;
  started: number;
  completed: number;
  /** abandoned ("ended early") */
  endedEarly: number;
  reports: number;
  /** interview items served in practice sessions */
  practiceServed: number;
  /** interview items served in every mode */
  questionsServed: number;
  shares: number;
  /** mean length of completed sessions (minutes, one decimal); null when none */
  avgSessionMin: number | null;
  byMode: AdminBreakdownRow<InterviewMode>[];
  byRole: AdminBreakdownRow<RoleId>[];
}

export interface AdminDay {
  /** YYYY-MM-DD in the viewer's time zone */
  date: string;
  started: number;
  completed: number;
  signups: number;
}

export interface AdminSystem {
  /** question writing, feedback and grading by the model */
  llm: boolean;
  model: string | null;
  /** cloud speech in and out (off → the browser's own voice features) */
  voice: boolean;
  runner: "docker" | "local" | "unavailable";
  runnerDetail: string;
}

export interface AdminStats {
  /** ISO time the numbers were read */
  at: string;
  /** IANA zone the day buckets use (the viewer's, from the pm-tz cookie; UTC until it's set) */
  tz: string;
  /** when this server process started — the in-memory limits count from here */
  serverSince: string;
  system: AdminSystem;
  limits: AdminLimit[];
  users: { total: number; today: number };
  periods: { d7: AdminPeriod; d30: AdminPeriod };
  /** the last 30 days, oldest first (today last) */
  days: AdminDay[];
}
