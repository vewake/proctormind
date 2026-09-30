import "server-only";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { toPublicEvaluation } from "@/server/engine/views";
import { toPublicRunResult } from "@/server/runner";
import type { InterviewReport, ItemAssist } from "@/lib/types";
import type { Interview } from "@/server/db/schema";

/**
 * "Export my data": everything the user added or produced, as one JSON document, streamed interview by
 * interview so a long history never sits in memory at once.
 *
 * Left out on purpose: the password hash and session tokens; server-only question material (item instances
 * with answer keys, rubrics, reference solutions, hidden tests — coding results go through
 * toPublicRunResult); the per-user pool of prepared-but-unseen questions; the engine's scratch state; and
 * cached "learn from this" explanations (they contain reference solutions and are rebuilt on demand).
 * Replay snapshots and code runs are capped per session (latest first) — final code is in each item.
 */

export const EXPORT_FORMAT = "proctormind-export";
export const EXPORT_VERSION = 1;
const MAX_CODE_RUNS_PER_SESSION = 200;
const MAX_SNAPSHOTS_PER_SESSION = 100;
const MAX_TURNS_PER_SESSION = 5000;

/** Keys that must never appear anywhere in an export, whatever a stored JSON blob happens to contain. */
const FORBIDDEN_KEYS = new Set(["instance", "referencePython", "rubric", "scalingGenerator", "passwordHash", "password_hash"]);

/** Deep copy without forbidden keys (defence in depth over JSON columns whose shape may grow). */
function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (!FORBIDDEN_KEYS.has(k)) out[k] = scrub(v);
    return out;
  }
  return value;
}

/** Practice help: which hints were shown and whether the solution was opened — not the solution itself. */
function publicAssist(a: ItemAssist | null | undefined) {
  if (!a) return null;
  return {
    hints: a.hints,
    hintsExhausted: a.hintsExhausted,
    solutionViewed: a.solution != null,
    keyPointsViewed: a.keyPoints != null,
  };
}

function publicReport(r: InterviewReport) {
  return {
    ...r,
    items: r.items.map((i) => ({ ...i, evaluation: toPublicEvaluation(i.evaluation), assist: publicAssist(i.assist) })),
  };
}

function interviewExport(iv: Interview) {
  const items = db
    .select()
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.interviewId, iv.id))
    .orderBy(asc(schema.interviewItems.seq))
    .all();
  const turns = db
    .select()
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, iv.id))
    .orderBy(asc(schema.transcriptTurns.createdAt))
    .limit(MAX_TURNS_PER_SESSION)
    .all();
  const runs = db
    .select()
    .from(schema.codeRuns)
    .where(eq(schema.codeRuns.interviewId, iv.id))
    .orderBy(desc(schema.codeRuns.createdAt))
    .limit(MAX_CODE_RUNS_PER_SESSION)
    .all();
  const snapshots = db
    .select()
    .from(schema.codeSnapshots)
    .where(eq(schema.codeSnapshots.interviewId, iv.id))
    .orderBy(desc(schema.codeSnapshots.createdAt))
    .limit(MAX_SNAPSHOTS_PER_SESSION)
    .all();
  const events = db.select().from(schema.proctorEvents).where(eq(schema.proctorEvents.interviewId, iv.id)).all();
  const report = db.select().from(schema.reports).where(eq(schema.reports.interviewId, iv.id)).get();

  return {
    id: iv.id,
    mode: iv.mode,
    status: iv.status,
    targetRole: iv.targetRole,
    roleId: iv.roleId ?? null,
    durationMin: iv.durationMin,
    practiceSettings: iv.settings ?? null,
    language: iv.language,
    plan: iv.plan,
    abilityEstimate: iv.theta,
    abilityHistory: iv.thetaHistory,
    startedAt: iv.startedAt,
    endedAt: iv.endedAt ?? null,
    createdAt: iv.createdAt,
    items: items.map((it) => ({
      id: it.id,
      seq: it.seq,
      kind: it.kind,
      difficulty: it.difficulty,
      status: it.status,
      content: it.content,
      personalization: it.personalization ?? null,
      response: it.response ?? null,
      draft: it.draft ?? null,
      evaluation: toPublicEvaluation(it.evaluation),
      assist: publicAssist(it.assist),
      score: it.score ?? null,
      startedAt: it.startedAt,
      submittedAt: it.submittedAt ?? null,
    })),
    transcript: turns.map((t) => ({
      id: t.id,
      itemId: t.itemId ?? null,
      role: t.role,
      text: t.text,
      trigger: t.trigger ?? null,
      voice: t.voice ?? null,
      analysis: t.analysis ?? null,
      createdAt: t.createdAt,
    })),
    codeRuns: runs.reverse().map((r) => ({
      id: r.id,
      itemId: r.itemId,
      kind: r.kind,
      language: r.language,
      code: r.code,
      result: toPublicRunResult(r.result),
      createdAt: r.createdAt,
    })),
    codeSnapshots: snapshots.reverse().map((s) => ({ itemId: s.itemId, language: s.language, code: s.code, createdAt: s.createdAt })),
    proctorEvents: events.map((e) => ({ itemId: e.itemId ?? null, type: e.type, detail: e.detail ?? null, createdAt: e.createdAt })),
    report: report ? publicReport(report.data) : null,
  };
}

/** Everything before the interviews (small). Null when the user doesn't exist. */
function headSections(userId: string, now: Date): [string, unknown][] | null {
  const user = db.select().from(schema.users).where(eq(schema.users.id, userId)).get();
  if (!user) return null;
  const profile = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const review = db.select().from(schema.resumeReviews).where(eq(schema.resumeReviews.userId, userId)).get();
  const sessions = db.select().from(schema.authSessions).where(eq(schema.authSessions.userId, userId)).all();
  return [
    ["format", EXPORT_FORMAT],
    ["version", EXPORT_VERSION],
    ["exportedAt", now.toISOString()],
    [
      "notes",
      "Your ProctorMind data. Not included: your password, sign-in tokens, and the answer keys, hidden tests and reference solutions behind questions.",
    ],
    ["account", { id: user.id, email: user.email, name: user.name, onboarded: user.onboarded, createdAt: user.createdAt }],
    [
      "profile",
      profile
        ? {
            targetRole: profile.targetRole,
            roleId: profile.roleId ?? null,
            experienceLevel: profile.experienceLevel,
            preferredLanguage: profile.preferredLanguage,
            focusAreas: profile.focusAreas,
            resumeFileName: profile.resumeFileName ?? null,
            resumeText: profile.resumeText ?? null,
            resume: profile.resume ?? null,
            updatedAt: profile.updatedAt,
          }
        : null,
    ],
    ["resumeReview", review ? { data: review.data, createdAt: review.createdAt } : null],
    ["signedInDevices", sessions.map((s) => ({ createdAt: s.createdAt, expiresAt: s.expiresAt }))],
  ];
}

function omitUser<T extends { userId: string }>(row: T): Omit<T, "userId"> {
  const { userId: _omit, ...rest } = row;
  void _omit;
  return rest;
}

/** Everything after the interviews. */
function tailSections(userId: string): [string, unknown][] {
  const plan = db.select().from(schema.prepPlans).where(eq(schema.prepPlans.userId, userId)).get();
  const stories = db.select().from(schema.stories).where(eq(schema.stories.userId, userId)).orderBy(asc(schema.stories.createdAt)).all();
  const loops = db.select().from(schema.onsiteLoops).where(eq(schema.onsiteLoops.userId, userId)).orderBy(asc(schema.onsiteLoops.createdAt)).all();
  const marks = db.select().from(schema.reviewMarks).where(eq(schema.reviewMarks.userId, userId)).orderBy(asc(schema.reviewMarks.createdAt)).all();
  const drills = db.select().from(schema.drillAttempts).where(eq(schema.drillAttempts.userId, userId)).orderBy(asc(schema.drillAttempts.createdAt)).all();
  const saved = db.select().from(schema.savedItems).where(eq(schema.savedItems.userId, userId)).orderBy(asc(schema.savedItems.createdAt)).all();
  const links = db.select().from(schema.shareLinks).where(eq(schema.shareLinks.userId, userId)).orderBy(asc(schema.shareLinks.createdAt)).all();
  return [
    ["prepPlan", plan ? omitUser(plan) : null],
    ["stories", stories.map(omitUser)],
    ["onsiteLoops", loops.map(omitUser)],
    ["reviewMarks", marks.map(({ itemId, outcome, createdAt }) => ({ itemId, outcome, createdAt }))],
    ["drills", drills.map(omitUser)],
    ["savedItems", saved.map(omitUser)],
    [
      "shareLinks",
      links.map((l) => ({
        id: l.id,
        interviewId: l.interviewId,
        options: l.options,
        views: l.views,
        expiresAt: l.expiresAt ?? null,
        revokedAt: l.revokedAt ?? null,
        createdAt: l.createdAt,
      })),
    ],
  ];
}

/** JSON.stringify with 2-space indent, re-indented to sit `depth` levels deep (strings never hold raw newlines). */
function pretty(value: unknown, depth: number): string {
  return JSON.stringify(scrub(value), null, 2).replace(/\n/g, `\n${"  ".repeat(depth)}`);
}

/** The export as text chunks, in document order. Yields nothing when the user doesn't exist. */
export function* exportChunks(userId: string, now: Date = new Date()): Generator<string> {
  const head = headSections(userId, now);
  if (!head) return;
  yield "{\n";
  for (const [key, value] of head) yield `  ${JSON.stringify(key)}: ${pretty(value, 1)},\n`;

  // interviews one at a time (ids first, rows loaded lazily)
  const ids = db
    .select({ id: schema.interviews.id })
    .from(schema.interviews)
    .where(eq(schema.interviews.userId, userId))
    .orderBy(asc(schema.interviews.createdAt))
    .all()
    .map((r) => r.id);
  yield '  "interviews": [';
  let first = true;
  for (let i = 0; i < ids.length; i += 50) {
    const rows = db.select().from(schema.interviews).where(inArray(schema.interviews.id, ids.slice(i, i + 50))).all();
    rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const iv of rows) {
      if (iv.userId !== userId) continue;
      yield `${first ? "\n" : ",\n"}    ${pretty(interviewExport(iv), 2)}`;
      first = false;
    }
  }
  yield first ? "],\n" : "\n  ],\n";

  const tail = tailSections(userId);
  for (const [n, [key, value]] of tail.entries()) {
    yield `  ${JSON.stringify(key)}: ${pretty(value, 1)}${n < tail.length - 1 ? "," : ""}\n`;
  }
  yield "}\n";
}

/** The export as a byte stream for a Response body (one interview per pull). */
export function exportStream(userId: string): ReadableStream<Uint8Array> {
  const chunks = exportChunks(userId);
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      try {
        const next = chunks.next();
        if (next.done) controller.close();
        else controller.enqueue(enc.encode(next.value));
      } catch (err) {
        console.error("[account] export failed mid-stream:", err);
        controller.error(err);
      }
    },
    cancel() {
      chunks.return(undefined);
    },
  });
}

/** True when the user exists (checked before starting a download so a 404 can still be a JSON error). */
export function hasAccount(userId: string): boolean {
  return Boolean(db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).get());
}
