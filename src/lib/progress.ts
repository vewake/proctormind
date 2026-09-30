/**
 * Progress, daily challenge and shareable-report types (client-safe). Owned by the progress module
 * (src/server/progress/**); extend freely, don't rename what the schema references.
 */
import type { Difficulty, InterviewMode, ItemKind, ItemStatus, Language, PracticeDifficulty, Readiness, RoleId } from "./types";

// ───────────────────────────── share links ─────────────────────────────

/** What a share link hides from the viewer (the owner picks when creating it). */
export interface ShareOptions {
  /** hide transcript quotes / highlights */
  hideTranscript: boolean;
  /** hide submitted code */
  hideCode: boolean;
  /** hide the candidate's name (shown as "Candidate") */
  anonymous: boolean;
}

export const DEFAULT_SHARE_OPTIONS: ShareOptions = { hideTranscript: false, hideCode: false, anonymous: false };

/** Link lifetimes offered in the share dialog (days; null = until revoked). */
export const SHARE_EXPIRY_DAYS = [1, 7, 30, 90] as const;
export const MAX_ACTIVE_SHARE_LINKS = 10;

/** POST /api/share */
export interface CreateShareRequest {
  interviewId: string;
  options: ShareOptions;
  /** null / omitted = never expires (until revoked) */
  expiresInDays?: number | null;
}

/** One of the owner's links (GET /api/share?interviewId=). `id` is the link's hash, never the token. */
export interface ShareLinkView {
  id: string;
  interviewId: string;
  options: ShareOptions;
  views: number;
  createdAt: string;
  expiresAt: string | null;
  status: "active" | "expired";
}

export interface CreateShareResponse {
  id: string;
  /** absolute link (as reached by the request) */
  url: string;
  /** "/share/<token>" — prefer window.location.origin + path in the browser */
  path: string;
  link: ShareLinkView;
}

/** One question on the public page — summary level only (no prompts, answers, tests or reference code). */
export interface SharedReportItem {
  seq: number;
  kind: ItemKind;
  title: string;
  difficulty: Difficulty;
  /** 0..100 */
  score: number;
  status: ItemStatus;
  summary: string;
  measuredComplexity: string | null;
  optimalComplexity: string | null;
  timeSec: number | null;
  hintsUsed: number;
  solutionViewed: boolean;
  /** the candidate's submitted code (null when hidden or not a coding answer) */
  code: { language: Language; code: string } | null;
}

/** The sanitized report behind a public share link. Built only from whitelisted report fields. */
export interface SharedReportView {
  candidate: string;
  anonymous: boolean;
  mode: InterviewMode;
  roleLabel: string;
  /** ISO start of the session */
  date: string;
  durationSec: number;
  overall: number;
  readiness: Readiness;
  understanding: number | null;
  dimensions: { key: string; label: string; score: number }[];
  strengths: string[];
  weaknesses: string[];
  topics: { topic: string; accuracy: number; attempts: number }[];
  practice: { attempted: number; solved: number; accuracy: number } | null;
  items: SharedReportItem[];
  /** empty when the transcript is hidden */
  highlights: { speaker: "candidate" | "interviewer"; text: string; note: string }[];
  options: ShareOptions;
}

// ───────────────────────────── habit: streaks & goal ─────────────────────────────

/** Days-a-week goals offered (stored in a cookie; default 5). */
export const WEEK_GOALS = [3, 4, 5, 6, 7] as const;
export const DEFAULT_WEEK_GOAL = 5;
export const WEEK_GOAL_COOKIE = "pm-week-goal";

export interface HabitDay {
  /** YYYY-MM-DD in the user's time zone */
  date: string;
  /** questions answered that day */
  count: number;
  /** after today (the calendar's last column is the current week) */
  future: boolean;
}

export interface HabitView {
  /** Monday-aligned, oldest first: whole weeks up to and including the current one */
  days: HabitDay[];
  currentStreak: number;
  bestStreak: number;
  activeToday: boolean;
  totalActiveDays: number;
  goal: {
    daysPerWeek: number;
    /** active days so far this week (Mon–Sun) */
    thisWeek: number;
    week: { date: string; label: string; active: boolean; isToday: boolean; future: boolean }[];
    /** consecutive weeks that met the goal, counting this week once it's met */
    weeksInARow: number;
  };
}

// ───────────────────────────── daily challenge ─────────────────────────────

export interface DailyChallenge {
  /** YYYY-MM-DD it is for */
  date: string;
  roleId: RoleId;
  topicId: string;
  topicLabel: string;
  difficulty: PracticeDifficulty;
  kinds: ItemKind[];
  /** why this topic today, in plain words */
  reason: string;
  /** "weak" = picked from your weak spots; "rotation" = the role's topic of the day */
  source: "weak" | "rotation";
  href: string;
  /** solved at least one question in this topic today */
  done: boolean;
  solvedToday: number;
  attemptedToday: number;
}

// ───────────────────────────── progress page ─────────────────────────────

export interface SkillPoint {
  id: string;
  date: string;
  /** YYYY-MM-DD in the user's time zone */
  day: string;
  mode: InterviewMode;
  /** 1 (warm-up) … 5 (expert): the question level the candidate handles about half the time */
  level: number;
  questions: number;
}

export interface ReadinessPoint {
  id: string;
  date: string;
  /** YYYY-MM-DD in the user's time zone */
  day: string;
  mode: InterviewMode;
  /** 0..100 */
  overall: number;
  readiness: Readiness;
}

export type TopicStatus = "new" | "weak" | "developing" | "strong";

export interface TopicHeat {
  topicId: string;
  label: string;
  group: string;
  /** 0..100 — chance of solving a question at your target level (null = not tried yet) */
  level: number | null;
  attempts: number;
  solved: number;
  status: TopicStatus;
  trend: "up" | "down" | "flat";
  lastPracticed: string | null;
  href: string;
}

export interface NextStep {
  kind: "topic" | "new-topic" | "mock" | "first";
  label: string;
  detail: string;
  href: string;
}

export interface WeeklyRecap {
  /** YYYY-MM-DD, inclusive (the last 7 days) */
  from: string;
  to: string;
  sessions: number;
  questions: number;
  solved: number;
  minutes: number;
  activeDays: number;
  goal: number;
  best: { id: string; mode: InterviewMode; overall: number } | null;
  /** topics practiced this week: best and worst results */
  strongest: { label: string; solved: number; attempts: number }[];
  needsWork: { label: string; solved: number; attempts: number }[];
  suggestion: NextStep | null;
}

export interface ProgressView {
  roleId: RoleId;
  roleLabel: string;
  roles: { id: RoleId; label: string; sessions: number }[];
  /** YYYY-MM-DD in the user's time zone */
  today: string;
  totals: {
    sessions: number;
    questions: number;
    solved: number;
    seconds: number;
    secondsThisWeek: number;
  };
  skill: {
    points: SkillPoint[];
    /** interview-ready range for the user's experience level, on the same 1..5 scale */
    band: { low: number; high: number; label: string };
    current: number | null;
    /** level change since the first session shown */
    change: number | null;
  };
  readiness: ReadinessPoint[];
  topics: TopicHeat[];
  modes: { mode: InterviewMode; count: number; avgScore: number | null }[];
  weeklyTime: { weekStart: string; minutes: number }[];
  habit: HabitView;
  challenge: DailyChallenge;
  next: NextStep[];
  recap: WeeklyRecap;
}

// ───────────────────────────── helpers ─────────────────────────────

const LEVEL_NAMES = ["Warm-up", "Easy", "Medium", "Hard", "Expert"] as const;

/** 1..5 level → "Medium", "Medium–Hard" (between two names when it sits near the middle). */
export function levelName(level: number): string {
  const l = Math.min(5, Math.max(1, level));
  const lo = Math.floor(l);
  const frac = l - lo;
  if (lo >= 5 || frac < 0.3) return LEVEL_NAMES[lo - 1];
  if (frac > 0.7) return LEVEL_NAMES[lo];
  return `${LEVEL_NAMES[lo - 1]}–${LEVEL_NAMES[lo]}`;
}

export const LEVEL_TICKS = LEVEL_NAMES.map((name, i) => ({ value: i + 1, name }));

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09-24" → "Sep 24" (locale-free, so server and browser render the same). */
export function shortDay(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${MONTHS[(m || 1) - 1]} ${d || 1}`;
}

/** "2026-09-24" → "September 2026"-style month name, short: "Sep". */
export function monthOf(day: string): string {
  return MONTHS[(Number(day.slice(5, 7)) || 1) - 1];
}

/** "2026-09-24" → "Thu, Sep 24" */
export function longDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${dow}, ${shortDay(day)}`;
}

/** 5400 → "1 h 30 min", 300 → "5 min", 0 → "0 min" */
export function formatMinutes(sec: number): string {
  const m = Math.max(0, Math.round(sec / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
