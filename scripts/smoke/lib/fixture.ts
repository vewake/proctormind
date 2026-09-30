/**
 * Fixtures for the smoke suite: throwaway users/profiles, interview helpers and DB pokes. Imports app
 * modules, so it must only be loaded after `prepareEnv()` (test files are imported by run.ts after that).
 */
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { Interview, InterviewItem, User } from "@/server/db/schema";
import { hashPassword, newId } from "@/server/auth";
import { rolePreset } from "@/lib/roles";
import type { CreateInterviewRequest, ExperienceLevel, ItemResponse, RoleId, VoiceMetrics } from "@/lib/types";
import { smokeEnv } from "./env";
import { skipTest } from "./harness";
import { ok } from "./assert";

let counter = 0;

export interface SmokeUser {
  user: User;
  email: string;
  password: string | null;
}

/**
 * A new user + profile (onboarded). `resume: true` parses the built-in sample resume (heuristic parser,
 * offline) and stores it. `password` stores a real scrypt hash (slow-ish: only when a test needs it).
 */
export async function createUser(
  opts: { name?: string; roleId?: RoleId; resume?: boolean; experienceLevel?: ExperienceLevel; password?: string } = {},
): Promise<SmokeUser> {
  const id = newId("u_smoke_");
  const email = `smoke+${++counter}.${id.slice(-6).toLowerCase()}@example.test`;
  const roleId = opts.roleId ?? "swe";
  db.insert(schema.users)
    .values({
      id,
      email,
      name: opts.name ?? "Smoke Tester",
      passwordHash: opts.password ? await hashPassword(opts.password) : "scrypt$smoke$0000",
      onboarded: true,
    })
    .run();
  db.insert(schema.profiles)
    .values({
      userId: id,
      roleId,
      targetRole: rolePreset(roleId).label,
      experienceLevel: opts.experienceLevel ?? "new_grad",
      preferredLanguage: "python",
    })
    .run();
  if (opts.resume) await attachSampleResume(id);
  const user = db.select().from(schema.users).where(eq(schema.users.id, id)).get()!;
  return { user, email, password: opts.password ?? null };
}

/** Parse + store the sample resume ("Maya Raman") for a user, like the onboarding "use a sample" button. */
export async function attachSampleResume(userId: string): Promise<void> {
  const { parseResume, saveParsedResume, SAMPLE_RESUME_TEXT, SAMPLE_RESUME_FILE_NAME } = await import("@/server/resume");
  const { profile } = await parseResume(SAMPLE_RESUME_TEXT);
  saveParsedResume(userId, { fileName: SAMPLE_RESUME_FILE_NAME, text: SAMPLE_RESUME_TEXT, resume: profile });
}

// ───────────────────────────── DB helpers ─────────────────────────────

export function interviewRow(id: string): Interview {
  const row = db.select().from(schema.interviews).where(eq(schema.interviews.id, id)).get();
  ok(row, `interview ${id} exists`);
  return row;
}

export function itemRows(interviewId: string): InterviewItem[] {
  return db
    .select()
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.interviewId, interviewId))
    .orderBy(asc(schema.interviewItems.seq))
    .all();
}

export function activeItem(interviewId: string): InterviewItem | null {
  return itemRows(interviewId).find((i) => i.status === "active") ?? null;
}

/** Shift every timestamp of an interview (and its items, turns, runs, snapshots) `ms` into the past. */
export function ageInterview(interviewId: string, ms: number): void {
  const back = (iso: string | null | undefined) => (iso ? new Date(Date.parse(iso) - ms).toISOString() : iso);
  const iv = interviewRow(interviewId);
  db.update(schema.interviews)
    .set({ startedAt: back(iv.startedAt)!, createdAt: back(iv.createdAt)!, endedAt: back(iv.endedAt) ?? null })
    .where(eq(schema.interviews.id, interviewId))
    .run();
  for (const it of itemRows(interviewId)) {
    db.update(schema.interviewItems)
      .set({ startedAt: back(it.startedAt)!, submittedAt: back(it.submittedAt) ?? null })
      .where(eq(schema.interviewItems.id, it.id))
      .run();
  }
  for (const t of db.select().from(schema.transcriptTurns).where(eq(schema.transcriptTurns.interviewId, interviewId)).all()) {
    db.update(schema.transcriptTurns).set({ createdAt: back(t.createdAt)! }).where(eq(schema.transcriptTurns.id, t.id)).run();
  }
  for (const r of db.select().from(schema.codeRuns).where(eq(schema.codeRuns.interviewId, interviewId)).all()) {
    db.update(schema.codeRuns).set({ createdAt: back(r.createdAt)! }).where(eq(schema.codeRuns.id, r.id)).run();
  }
}

/** Add a transcript turn (e.g. a spoken candidate answer). */
export function addTurn(
  interviewId: string,
  itemId: string | null,
  role: "candidate" | "interviewer" | "system",
  text: string,
  at: Date = new Date(),
): string {
  const id = newId("turn_");
  db.insert(schema.transcriptTurns).values({ id, interviewId, itemId, role, text, createdAt: at.toISOString() }).run();
  return id;
}

// ───────────────────────────── answering ─────────────────────────────

/** A response that answers the item well without the code runner: MCQ → the key, conceptual → the rubric. */
export function goodOfflineResponse(item: InterviewItem): ItemResponse | null {
  const inst = item.instance;
  if (inst.kind === "mcq") return { kind: "mcq", choiceIndex: inst.answerIndex };
  if (inst.kind === "conceptual") {
    const text = inst.rubric.join(". ") || "I would explain the trade-offs, the data structures involved and the complexity.";
    return { kind: "conceptual", text: `${text}. I would also walk through an example and discuss edge cases in detail.` };
  }
  return null;
}

/** A clearly wrong MCQ choice. */
export function wrongChoice(item: InterviewItem): ItemResponse {
  const inst = item.instance;
  if (inst.kind !== "mcq") throw new Error("wrongChoice: not an MCQ");
  return { kind: "mcq", choiceIndex: (inst.answerIndex + 1) % inst.options.length };
}

// ───────────────────────────── runner ─────────────────────────────

export async function runnerMode(): Promise<"docker" | "local" | "unavailable"> {
  const { getRunnerMode } = await import("@/server/runner");
  return getRunnerMode();
}

/** Skip the current test unless code can be executed (RUNNER_MODE=local needs python3 on this machine). */
export async function requireRunner(): Promise<void> {
  const mode = await runnerMode();
  if (mode === "unavailable") skipTest("code runner unavailable (no python3 / Docker) — runner-backed checks skipped");
}

// ───────────────────────────── misc ─────────────────────────────

export function tempDir(): string {
  return smokeEnv().dir;
}

/** Complete an interview and build its report the way POST /finish does. */
export async function finishInterview(interviewId: string) {
  const { settleActiveItem } = await import("@/server/engine");
  const { completeInterview, ensureReport } = await import("@/server/report");
  const iv = interviewRow(interviewId);
  if (iv.status === "active") await settleActiveItem(iv);
  completeInterview(interviewRow(interviewId));
  return ensureReport(interviewId);
}

export const SAMPLE_VOICE: VoiceMetrics = {
  durationSec: 24,
  speechSec: 20,
  wordCount: 58,
  wordsPerMinute: 145,
  fillerCount: 3,
  pauseCount: 4,
  longPauseCount: 1,
  meanPauseSec: 0.7,
  pitchMeanHz: 180,
  pitchStdHz: 25,
  confidence: 0.72,
  hesitation: 0.2,
};

/**
 * Create a session and answer up to `answers` items offline (MCQ → the key, conceptual → spoken + typed
 * rubric; coding is skipped), optionally with proctoring events, then (by default) finish it and build the
 * report. Returns the interview id.
 */
export async function playSession(
  user: User,
  req: CreateInterviewRequest,
  opts: { answers?: number; proctor?: boolean; finish?: boolean; wrongMcq?: boolean } = {},
): Promise<string> {
  const { beginInterview, createInterview, nextItem, submitItem } = await import("@/server/engine");
  const { id } = await createInterview(user, req);
  beginInterview(user.id, id);
  const answers = opts.answers ?? 3;
  for (let i = 0; i < answers + 4 && itemRows(id).filter((it) => it.evaluation).length < answers; i++) {
    const cur = activeItem(id);
    if (!cur) break;
    let resp = goodOfflineResponse(cur);
    if (resp?.kind === "mcq" && opts.wrongMcq && i % 2 === 1) resp = wrongChoice(cur);
    if (resp?.kind === "conceptual") {
      const turnId = addTurn(id, cur.id, "candidate", resp.text);
      db.update(schema.transcriptTurns).set({ voice: SAMPLE_VOICE }).where(eq(schema.transcriptTurns.id, turnId)).run();
      addTurn(id, cur.id, "interviewer", "Good. How would that change if the input were ten times larger?");
    }
    if (resp) await submitItem(user.id, id, { itemId: cur.id, response: resp });
    const r = await nextItem(user.id, id, { itemId: cur.id });
    if (r.done) break;
  }
  if (opts.proctor) {
    for (const type of ["tab_hidden", "tab_hidden", "paste"] as const) {
      db.insert(schema.proctorEvents).values({ id: newId("pe_"), interviewId: id, itemId: null, type, detail: null }).run();
    }
  }
  if (opts.finish ?? true) await finishInterview(id);
  return id;
}

/** Rows of a table for one user (quick existence checks). */
export function countWhere(table: "savedItems" | "shareLinks" | "stories" | "drillAttempts", userId: string): number {
  const t = schema[table];
  return db.select({ id: t.id }).from(t).where(and(eq(t.userId, userId))).all().length;
}
