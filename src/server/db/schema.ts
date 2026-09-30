import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";
import type {
  ExperienceLevel,
  InterviewMode,
  InterviewReport,
  InterviewStatus,
  ItemEvaluation,
  ItemInstance,
  ItemKind,
  ItemResponse,
  ItemStatus,
  Language,
  Personalization,
  ProctorEventType,
  PublicItemContent,
  Difficulty,
  StoredCodingProblem,
  McqCategory,
  McqInstance,
  ConceptualQuestion,
  ResumeProfile,
  RunResult,
  TranscriptRole,
  TurnAnalysis,
  VoiceMetrics,
  AgentTrigger,
  ItemAssist,
  PracticeSettings,
  RoleId,
} from "@/lib/types";

/** ISO timestamp default */
const now = () => new Date().toISOString();

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  onboarded: integer("onboarded", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

export const authSessions = sqliteTable("auth_sessions", {
  /** sha256(token) hex — the raw token lives only in the cookie */
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

export const profiles = sqliteTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  targetRole: text("target_role").notNull().default("Software Engineer"),
  /** role preset; null on old rows → matchRolePreset(targetRole) */
  roleId: text("role_id").$type<RoleId>(),
  experienceLevel: text("experience_level").$type<ExperienceLevel>().notNull().default("new_grad"),
  preferredLanguage: text("preferred_language").$type<Language>().notNull().default("python"),
  resumeFileName: text("resume_file_name"),
  resumeText: text("resume_text"),
  resume: text("resume", { mode: "json" }).$type<ResumeProfile | null>(),
  focusAreas: text("focus_areas", { mode: "json" }).$type<string[]>().notNull().default([]),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});

export const interviews = sqliteTable(
  "interviews",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mode: text("mode").$type<InterviewMode>().notNull(),
    status: text("status").$type<InterviewStatus>().notNull().default("active"),
    targetRole: text("target_role").notNull(),
    /** role preset; null on old rows → matchRolePreset(targetRole) */
    roleId: text("role_id").$type<RoleId>(),
    /** 0 = untimed (practice) */
    durationMin: integer("duration_min").notNull(),
    /** practice sessions: difficulty / types / topics (null otherwise) */
    settings: text("settings", { mode: "json" }).$type<PracticeSettings | null>(),
    language: text("language").$type<Language>().notNull().default("python"),
    /** ordered list of item kinds to serve, e.g. ["mcq","mcq","coding","conceptual"] */
    plan: text("plan", { mode: "json" }).$type<ItemKind[]>().notNull(),
    theta: real("theta").notNull().default(0),
    thetaHistory: text("theta_history", { mode: "json" })
      .$type<{ seq: number; theta: number }[]>()
      .notNull()
      .default([]),
    /** engine scratch space (seen tags, rng seed, …) */
    engineState: text("engine_state", { mode: "json" }).$type<Record<string, unknown>>().notNull().default({}),
    startedAt: text("started_at").notNull().$defaultFn(now),
    endedAt: text("ended_at"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("interviews_user_idx").on(t.userId)],
);

export const interviewItems = sqliteTable(
  "interview_items",
  {
    id: text("id").primaryKey(),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    bankId: text("bank_id").notNull(),
    kind: text("kind").$type<ItemKind>().notNull(),
    difficulty: integer("difficulty").notNull(),
    status: text("status").$type<ItemStatus>().notNull().default("active"),
    /** server-only materialized item (may contain answers) */
    instance: text("instance", { mode: "json" }).$type<ItemInstance>().notNull(),
    /** client-safe content, possibly reframed around the candidate's resume */
    content: text("content", { mode: "json" }).$type<PublicItemContent>().notNull(),
    personalization: text("personalization", { mode: "json" }).$type<Personalization | null>(),
    draft: text("draft", { mode: "json" }).$type<ItemResponse | null>(),
    response: text("response", { mode: "json" }).$type<ItemResponse | null>(),
    /** full evaluation (may include hidden test io) — strip before sending to client */
    evaluation: text("evaluation", { mode: "json" }).$type<ItemEvaluation | null>(),
    /** practice: hints / solution revealed on this item */
    assist: text("assist", { mode: "json" }).$type<ItemAssist | null>(),
    /** 0..1 normalized item score used by IRT */
    score: real("score"),
    startedAt: text("started_at").notNull().$defaultFn(now),
    submittedAt: text("submitted_at"),
  },
  (t) => [index("items_interview_idx").on(t.interviewId)],
);

export const transcriptTurns = sqliteTable(
  "transcript_turns",
  {
    id: text("id").primaryKey(),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    itemId: text("item_id"),
    role: text("role").$type<TranscriptRole>().notNull(),
    text: text("text").notNull(),
    trigger: text("trigger").$type<AgentTrigger | null>(),
    voice: text("voice", { mode: "json" }).$type<VoiceMetrics | null>(),
    analysis: text("analysis", { mode: "json" }).$type<TurnAnalysis | null>(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("turns_interview_idx").on(t.interviewId)],
);

export const codeRuns = sqliteTable(
  "code_runs",
  {
    id: text("id").primaryKey(),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    kind: text("kind").$type<"run" | "submit">().notNull(),
    language: text("language").$type<Language>().notNull(),
    code: text("code").notNull(),
    result: text("result", { mode: "json" }).$type<RunResult>().notNull(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("runs_item_idx").on(t.itemId)],
);

export const proctorEvents = sqliteTable(
  "proctor_events",
  {
    id: text("id").primaryKey(),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    itemId: text("item_id"),
    type: text("type").$type<ProctorEventType>().notNull(),
    detail: text("detail"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("proctor_interview_idx").on(t.interviewId)],
);

/**
 * Pool of AI-generated, verified questions per user (filled in the background after onboarding and
 * during interviews). The engine consumes from it; the bank is the fallback.
 */
export type GeneratedPayload =
  | { kind: "coding"; problem: StoredCodingProblem }
  | { kind: "mcq"; category: McqCategory; title: string; topics: string[]; tags: string[]; instance: McqInstance }
  | { kind: "conceptual"; question: ConceptualQuestion };

export const generatedItems = sqliteTable(
  "generated_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ItemKind>().notNull(),
    difficulty: integer("difficulty").$type<Difficulty>().notNull(),
    /** role preset it was generated for; null on old rows = "swe" */
    roleId: text("role_id").$type<RoleId>(),
    /** practice topic id it was generated for (src/lib/roles.ts), if any */
    topic: text("topic"),
    /** canonical tags (JSON array) for matching */
    tags: text("tags", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** mcq category, when kind = mcq */
    category: text("category"),
    title: text("title").notNull(),
    data: text("data", { mode: "json" }).$type<GeneratedPayload>().notNull(),
    /** "ready" | "used" */
    status: text("status").$type<"ready" | "used">().notNull().default("ready"),
    usedInInterviewId: text("used_in_interview_id"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [
    index("generated_user_idx").on(t.userId, t.kind, t.status),
    index("generated_user_role_idx").on(t.userId, t.roleId, t.kind, t.status),
  ],
);

export const reports = sqliteTable("reports", {
  interviewId: text("interview_id")
    .primaryKey()
    .references(() => interviews.id, { onDelete: "cascade" }),
  data: text("data", { mode: "json" }).$type<InterviewReport>().notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

export type User = typeof users.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type Interview = typeof interviews.$inferSelect;
export type InterviewItem = typeof interviewItems.$inferSelect;
export type TranscriptTurnRow = typeof transcriptTurns.$inferSelect;
export type CodeRun = typeof codeRuns.$inferSelect;
export type ProctorEventRow = typeof proctorEvents.$inferSelect;
export type GeneratedItemRow = typeof generatedItems.$inferSelect;

// ───────────────────────────── prep (plans, explanations, stories, onsite loops) ─────────────────────────────
// Owned by src/server/prep. Types come from src/lib/prep.ts (inline imports keep the header untouched).

/** One goal-based prep plan per user. */
export const prepPlans = sqliteTable("prep_plans", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  roleId: text("role_id").$type<import("@/lib/types").RoleId>().notNull(),
  targetRole: text("target_role").notNull(),
  /** YYYY-MM-DD or null (open-ended) */
  interviewDate: text("interview_date"),
  hoursPerWeek: integer("hours_per_week").notNull(),
  jobDescription: text("job_description"),
  jdSkills: text("jd_skills", { mode: "json" }).$type<string[]>().notNull().default([]),
  focusTopics: text("focus_topics", { mode: "json" }).$type<string[]>().notNull().default([]),
  targetLevel: integer("target_level").$type<Difficulty>().notNull().default(3),
  /** plan task id → ISO time it was ticked by hand */
  done: text("done", { mode: "json" }).$type<Record<string, string>>().notNull().default({}),
  createdAt: text("created_at").notNull().$defaultFn(now),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});

/** Cached "learn from this mistake" explanations (one per interview item). */
export const itemExplanations = sqliteTable("item_explanations", {
  itemId: text("item_id")
    .primaryKey()
    .references(() => interviewItems.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  data: text("data", { mode: "json" }).$type<import("@/lib/prep").Explanation>().notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

/** STAR story bank for behavioral rounds. */
export const stories = sqliteTable(
  "stories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    competencies: text("competencies", { mode: "json" }).$type<string[]>().notNull().default([]),
    situation: text("situation").notNull().default(""),
    task: text("task").notNull().default(""),
    action: text("action").notNull().default(""),
    result: text("result").notNull().default(""),
    reflection: text("reflection").notNull().default(""),
    source: text("source").$type<"manual" | "resume">().notNull().default("manual"),
    anchor: text("anchor"),
    feedback: text("feedback", { mode: "json" }).$type<import("@/lib/prep").StoryFeedback | null>(),
    createdAt: text("created_at").notNull().$defaultFn(now),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [index("stories_user_idx").on(t.userId)],
);

/** Virtual onsite loops: several rounds (ordinary interviews) + a committee-style debrief. */
export const onsiteLoops = sqliteTable(
  "onsite_loops",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: text("role_id").$type<import("@/lib/types").RoleId>().notNull(),
    targetRole: text("target_role").notNull(),
    status: text("status").$type<"active" | "completed" | "abandoned">().notNull().default("active"),
    rounds: text("rounds", { mode: "json" }).$type<import("@/lib/prep").OnsiteRound[]>().notNull(),
    debrief: text("debrief", { mode: "json" }).$type<import("@/lib/prep").OnsiteDebrief | null>(),
    createdAt: text("created_at").notNull().$defaultFn(now),
    completedAt: text("completed_at"),
  },
  (t) => [index("onsite_user_idx").on(t.userId)],
);

/** Self-reported reviews of a missed question ("I've got it now" / "still shaky") — feeds the review queue. */
export const reviewMarks = sqliteTable(
  "review_marks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => interviewItems.id, { onDelete: "cascade" }),
    outcome: text("outcome").$type<"knew" | "shaky">().notNull(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("review_marks_user_idx").on(t.userId)],
);

export type PrepPlanRow = typeof prepPlans.$inferSelect;
export type ReviewMarkRow = typeof reviewMarks.$inferSelect;
export type ItemExplanationRow = typeof itemExplanations.$inferSelect;
export type StoryRow = typeof stories.$inferSelect;
export type OnsiteLoopRow = typeof onsiteLoops.$inferSelect;

// ───────────── progress & coaching (share links, replay snapshots, drills, resume coach) ─────────────

/** Read-only share links for a report. id = sha256(token); the raw token only lives in the URL. */
export const shareLinks = sqliteTable(
  "share_links",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    options: text("options", { mode: "json" }).$type<import("@/lib/progress").ShareOptions>().notNull(),
    views: integer("views").notNull().default(0),
    expiresAt: text("expires_at"),
    revokedAt: text("revoked_at"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("share_interview_idx").on(t.interviewId), index("share_user_idx").on(t.userId)],
);

/** Editor snapshots over time (session replay). Written at most every few seconds per item while coding. */
export const codeSnapshots = sqliteTable(
  "code_snapshots",
  {
    id: text("id").primaryKey(),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    language: text("language").$type<Language>().notNull(),
    code: text("code").notNull(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("snapshots_item_idx").on(t.interviewId, t.itemId)],
);

/** Communication drills: a pitch or a re-recorded answer, with feedback. */
export const drillAttempts = sqliteTable(
  "drill_attempts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<import("@/lib/coaching").DrillKind>().notNull(),
    /** rerecord: the transcript turn / item being re-answered; pitch: target length, e.g. "60" */
    ref: text("ref"),
    prompt: text("prompt").notNull(),
    transcript: text("transcript").notNull(),
    durationSec: real("duration_sec").notNull(),
    voice: text("voice", { mode: "json" }).$type<VoiceMetrics | null>(),
    feedback: text("feedback", { mode: "json" }).$type<import("@/lib/coaching").DrillFeedback | null>(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("drills_user_idx").on(t.userId, t.kind)],
);

/** Resume coach results, cached per resume version (hash of the stored resume). */
export const resumeReviews = sqliteTable("resume_reviews", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  resumeHash: text("resume_hash").notNull(),
  data: text("data", { mode: "json" }).$type<import("@/lib/coaching").ResumeReview>().notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

export type ShareLinkRow = typeof shareLinks.$inferSelect;
export type CodeSnapshotRow = typeof codeSnapshots.$inferSelect;
export type DrillAttemptRow = typeof drillAttempts.$inferSelect;
export type ResumeReviewRow = typeof resumeReviews.$inferSelect;

// ───────────── saved questions (bookmarks + personal notes) ─────────────

/** A question the user bookmarked from a report / review, with their own note. One row per (user, item). */
export const savedItems = sqliteTable(
  "saved_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    interviewId: text("interview_id")
      .notNull()
      .references(() => interviews.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    note: text("note").notNull().default(""),
    /** user labels, e.g. ["revisit", "tricky"] */
    labels: text("labels", { mode: "json" }).$type<string[]>().notNull().default([]),
    createdAt: text("created_at").notNull().$defaultFn(now),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [index("saved_user_idx").on(t.userId), index("saved_item_idx").on(t.userId, t.itemId)],
);

export type SavedItemRow = typeof savedItems.$inferSelect;
