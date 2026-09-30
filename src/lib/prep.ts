/**
 * End-to-end prep: goal-based plans, topic mastery + review queue, learn-from-mistake explanations,
 * the STAR story bank and virtual onsite loops. Client-safe view types (the server lives in src/server/prep).
 */
import type { Difficulty, InterviewMode, ItemKind, Language, PracticeDifficulty, PracticeSettings, RoleId } from "./types";

// ───────────────────────────── plan ─────────────────────────────

export const HOURS_PER_WEEK_OPTIONS = [3, 5, 8, 12] as const;

/** What the user tells us (PUT /api/prep/plan). */
export interface PrepPlanInput {
  roleId: RoleId;
  /** free-text title, e.g. "ML Engineer at a fintech" (defaults to the preset label) */
  targetRole?: string;
  /** YYYY-MM-DD, or null for an open-ended 4-week plan */
  interviewDate: string | null;
  hoursPerWeek: number;
  /** optional pasted job description (steers focus topics) */
  jobDescription?: string;
}

/** Stored plan (prep_plans row, client-safe). */
export interface PrepPlanRecord {
  roleId: RoleId;
  targetRole: string;
  interviewDate: string | null;
  hoursPerWeek: number;
  jobDescription: string | null;
  /** skills the job description asks for (display) */
  jdSkills: string[];
  /** practice topic ids to prioritise (from the role + job description) */
  focusTopics: string[];
  /** level to reach: 2 easy · 3 medium · 4 hard */
  targetLevel: Difficulty;
  createdAt: string;
  updatedAt: string;
}

export type PlanTaskKind = "practice" | "review" | "mock" | "behavioral" | "stories" | "onsite" | "rest";

export interface PlanTask {
  /** stable per plan + date + slot, e.g. "2026-09-24:practice" */
  id: string;
  date: string;
  kind: PlanTaskKind;
  title: string;
  detail: string;
  minutes: number;
  /** where "Start" goes (practice deep link, /review/…, /onsite, /stories) */
  href: string | null;
  topics: string[];
  done: boolean;
  /** done was detected from activity (vs ticked by hand) */
  auto: boolean;
}

export interface PlanDay {
  date: string;
  /** "Today", "Tomorrow", "Thu 26" */
  label: string;
  tasks: PlanTask[];
  minutes: number;
  isToday: boolean;
  isInterviewDay: boolean;
}

export interface ReadinessForecast {
  /** 0..100 — chance of handling a target-level question in your focus topics today */
  now: number;
  /** 0..100 projected on the interview date at the planned pace (null without a date) */
  atDate: number | null;
  /** YYYY-MM-DD when we expect you to reach "ready" (≥ READY_AT) at this pace; null if > 6 months */
  readyBy: string | null;
  onTrack: boolean;
  /** hours/week needed to be ready by the date (null without a date or when already on track) */
  hoursNeeded: number | null;
  note: string;
}

export const READY_AT = 75;

export interface PrepPlanView {
  plan: PrepPlanRecord;
  roleLabel: string;
  daysLeft: number | null;
  today: PlanDay;
  /** today + the next 6 days */
  week: PlanDay[];
  forecast: ReadinessForecast;
  /** focus topics first, then the rest the user has touched */
  topics: TopicMastery[];
  review: { due: ReviewCard[]; upcoming: number; cleared: number };
  stats: { streakDays: number; minutesThisWeek: number; targetMinutesThisWeek: number };
}

// ───────────────────────────── mastery & review ─────────────────────────────

export type MasteryStatus = "new" | "weak" | "developing" | "strong";

export interface TopicMastery {
  topicId: string;
  label: string;
  group: string;
  /** 0..1 — estimated chance of solving a question at the target level */
  level: number;
  /** 0..1 — how much recent evidence backs the estimate */
  confidence: number;
  attempts: number;
  solved: number;
  lastPracticed: string | null;
  trend: "up" | "down" | "flat";
  status: MasteryStatus;
  /** part of the plan's focus */
  focus: boolean;
  /** practice deep link at the right difficulty */
  practiceHref: string;
}

export interface ReviewCard {
  itemId: string;
  interviewId: string;
  title: string;
  kind: ItemKind;
  difficulty: Difficulty;
  topicId: string | null;
  topicLabel: string | null;
  missedAt: string;
  dueAt: string;
  intervalDays: number;
  /** successful reviews so far */
  reps: number;
  status: "due" | "upcoming" | "cleared";
  /** 0..100, null when skipped */
  score: number | null;
  reason: "skipped" | "wrong" | "partial";
  practiceHref: string;
}

export interface MasteryView {
  roleId: RoleId;
  targetLevel: Difficulty;
  topics: TopicMastery[];
  review: ReviewCard[];
}

// ───────────────────────────── learn from a mistake ─────────────────────────────

export interface Explanation {
  itemId: string;
  title: string;
  kind: ItemKind;
  difficulty: Difficulty;
  /** the core idea, short enough to read aloud in about a minute */
  keyIdea: string;
  /** specific to what they answered (empty when we have nothing to go on) */
  whatWentWrong: string;
  /** walkthrough of the solution */
  steps: string[];
  pitfalls: string[];
  /** coding: a reference solution */
  solution: { language: Language; code: string; time: string; space: string } | null;
  /** conceptual: key points of a strong answer; MCQ: the correct option + why */
  modelAnswer: string[] | null;
  similar: { href: string; label: string };
  generatedBy: "ai" | "template";
}

/** The question + the candidate's attempt, shown next to the explanation. */
export interface ReviewItemView {
  itemId: string;
  interviewId: string;
  title: string;
  kind: ItemKind;
  difficulty: Difficulty;
  status: "submitted" | "skipped" | "active";
  /** 0..100 */
  score: number | null;
  prompt: string;
  /** MCQ options (with the candidate's and the correct choice once closed) */
  options: string[] | null;
  choiceIndex: number | null;
  answerIndex: number | null;
  /** coding: their code; conceptual: their answer text */
  attempt: { language: Language | null; text: string } | null;
  resultLine: string | null;
  topicLabel: string | null;
  explanation: Explanation | null;
}

// ───────────────────────────── stories (behavioral) ─────────────────────────────

export const COMPETENCIES = [
  { id: "ownership", label: "Ownership", prompt: "a time you took ownership of something outside your job description" },
  { id: "conflict", label: "Conflict", prompt: "a time you disagreed with a teammate or manager" },
  { id: "failure", label: "Failure", prompt: "a time you failed or made a mistake" },
  { id: "ambiguity", label: "Ambiguity", prompt: "a time you had to make progress with unclear requirements" },
  { id: "deadline", label: "Pressure", prompt: "a time you delivered under a tight deadline" },
  { id: "leadership", label: "Leadership", prompt: "a time you led a project or people without formal authority" },
  { id: "influence", label: "Influence", prompt: "a time you convinced others to change direction" },
  { id: "impact", label: "Impact", prompt: "the project you're most proud of and its impact" },
  { id: "teamwork", label: "Teamwork", prompt: "a time you helped a struggling teammate" },
  { id: "learning", label: "Learning", prompt: "a time you had to learn something new quickly" },
  { id: "customer", label: "Customer focus", prompt: "a time you went out of your way for a user or customer" },
  { id: "tradeoff", label: "Trade-offs", prompt: "a hard technical trade-off you made and why" },
] as const;

export type CompetencyId = (typeof COMPETENCIES)[number]["id"];

export interface StoryInput {
  title: string;
  competencies: CompetencyId[];
  situation: string;
  task: string;
  action: string;
  result: string;
  reflection: string;
}

export interface StoryFeedback {
  /** 0..100 */
  score: number;
  parts: Record<"situation" | "task" | "action" | "result" | "reflection", { score: number; note: string }>;
  /** 0..1 — "I did" vs "we did" */
  ownership: number;
  quantified: boolean;
  /** rough spoken length */
  spokenSec: number;
  suggestions: string[];
  generatedBy: "ai" | "template";
  createdAt: string;
}

export interface StoryView extends StoryInput {
  id: string;
  source: "manual" | "resume";
  /** project / company the story is about, when drafted from the resume */
  anchor: string | null;
  feedback: StoryFeedback | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoryBankView {
  stories: StoryView[];
  /** competency → story ids covering it */
  coverage: { id: CompetencyId; label: string; storyIds: string[] }[];
  hasResume: boolean;
}

// ───────────────────────────── virtual onsite ─────────────────────────────

export type OnsiteRoundKind = "screen" | "coding" | "domain" | "deep-dive" | "behavioral";
export type RoundVerdict = "strong_hire" | "hire" | "lean_no" | "no_hire";

export const VERDICT_LABELS: Record<RoundVerdict, string> = {
  strong_hire: "Strong hire",
  hire: "Hire",
  lean_no: "Leaning no",
  no_hire: "No hire",
};

export interface OnsiteRound {
  key: string;
  kind: OnsiteRoundKind;
  label: string;
  blurb: string;
  mode: InterviewMode;
  /** 0 = untimed (domain rounds run as focused practice) */
  durationMin: number;
  practice?: PracticeSettings;
  interviewId: string | null;
  status: "pending" | "active" | "completed" | "skipped";
  /** 0..100 once the round's report exists */
  score: number | null;
  verdict: RoundVerdict | null;
}

export interface OnsiteDebrief {
  decision: "hire" | "borderline" | "no_hire";
  headline: string;
  summary: string;
  rounds: { key: string; label: string; verdict: RoundVerdict | null; score: number | null; signals: string[] }[];
  strengths: string[];
  risks: string[];
  /** the few things to fix before the real loop */
  fixFirst: string[];
  generatedBy: "ai" | "template";
  createdAt: string;
}

export interface OnsiteLoopView {
  id: string;
  roleId: RoleId;
  targetRole: string;
  status: "active" | "completed" | "abandoned";
  rounds: OnsiteRound[];
  /** key of the next round to take (null when all are done) */
  next: string | null;
  debrief: OnsiteDebrief | null;
  createdAt: string;
  completedAt: string | null;
}

export interface OnsiteSummary {
  id: string;
  targetRole: string;
  status: OnsiteLoopView["status"];
  done: number;
  total: number;
  decision: OnsiteDebrief["decision"] | null;
  createdAt: string;
}

// ───────────────────────────── shared helpers ─────────────────────────────

/** Practice deep link understood by the setup screen. */
export function practiceHref(opts: {
  topics?: string[];
  difficulty?: PracticeDifficulty;
  kinds?: ItemKind[];
  role?: RoleId;
}): string {
  const q = new URLSearchParams({ mode: "practice" });
  if (opts.kinds?.length) q.set("kinds", opts.kinds.join(","));
  if (opts.topics?.length) q.set("topics", opts.topics.join(","));
  if (opts.difficulty) q.set("difficulty", opts.difficulty);
  if (opts.role) q.set("role", opts.role);
  return `/interview/new?${q.toString().replace(/%2C/g, ",")}`;
}

/** Item difficulty (1..5) → the practice difficulty to retry it at. */
export function practiceDifficultyFor(d: number): PracticeDifficulty {
  return d <= 2 ? "easy" : d >= 4 ? "hard" : "medium";
}
