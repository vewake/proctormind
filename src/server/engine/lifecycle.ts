import "server-only";
import { matchRolePreset, rolePreset } from "@/lib/roles";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { Interview, InterviewItem, Profile, User } from "@/server/db/schema";
import { newId } from "@/server/auth";
import { getCapabilities } from "@/server/capabilities";
import { HttpError, badRequest, conflict } from "@/server/http";
import { getOwnedInterview, getProfile, getUserById } from "@/server/queries";
import { getRunnerMode, runCustom, runTests, toPublicRunResult } from "@/server/runner";
import { resolveCodingProblem } from "@/server/problems";
import { firstName } from "@/lib/utils";
import {
  INTERVIEW_MODES,
  type CreateInterviewRequest,
  type InterviewItemView,
  type InterviewStateView,
  type InterviewSummary,
  type ItemResponse,
  type NextResponse,
  type RoleId,
  type RunRequest,
  type RunResult,
  type SubmitRequest,
  type SubmitResponse,
  type TestCase,
  type TestStatus,
} from "@/lib/types";
import { PRIOR_MEAN, estimateTheta, itemParams } from "./irt";
import { buildPlan } from "./plan";
import { buildResumeSet } from "./resume-questions";
import { engineStateColumn, patchEngineState, readEngineState, roleOf, type EngineState } from "./state";
import {
  buildPrepContext,
  candidateProfileFor,
  getInterviewRow,
  getItemOr404,
  kickSlot,
  loadItems,
  materializeNext,
  prepContextFor,
} from "./materialize";
import { generationContext, userHistory, warmPoolDuringInterview } from "./generation";
import {
  answeredCount,
  lastActivityAt,
  latestRoleTheta,
  materializePractice,
  practiceBand,
  practiceScore,
  practiceStatsFor,
  practiceStatsOf,
  prefetchPractice,
} from "./practice";
import {
  RUNNER_UNAVAILABLE,
  conceptualAnswer,
  gradeCoding,
  gradeConceptual,
  gradeMcq,
  type GradeResult,
} from "./grading";
import { toItemView, toPublicEvaluation, toTranscriptTurn, withheldItemView } from "./views";
import { engineGlobals, errorMessage, hash32, round, withLock } from "./util";

/** Keep at most this many active interviews per user (older ones are marked abandoned). */
const MAX_ACTIVE = 3;
/** `next` right after a new item was created (double click) returns that item instead of skipping it. */
const FRESH_ITEM_MS = 4_000;
/** Small grace after the scheduled end before `next` reports done. */
const NEXT_GRACE_MS = 30_000;
/** A timed session this long past its end (the room normally finishes it itself) is finalized server-side. */
const EXPIRE_GRACE_MS = 3 * 60_000;
/** An untimed practice session idle this long is closed. */
const PRACTICE_IDLE_MS = 2 * 60 * 60_000;

// ───────────── helpers ─────────────

/** Untimed sessions (durationMin 0) never run out of time. */
function timeUp(interview: Interview, graceMs: number): boolean {
  if (interview.durationMin <= 0) return false;
  return Date.now() >= Date.parse(interview.startedAt) + interview.durationMin * 60_000 + graceMs;
}

/**
 * Role for a new session: explicit roleId → a typed role that differs from the profile's → the profile's role.
 * The display role is the typed/profile text when it matches that preset, else the preset's label (so an
 * "ML Engineer" session never shows the profile's "Backend Engineer").
 */
function resolveRole(profile: Profile, req: Pick<CreateInterviewRequest, "roleId" | "targetRole">): { roleId: RoleId; targetRole: string } {
  const typed = req.targetRole?.trim() || null;
  const profileRoleId = profile.roleId ?? matchRolePreset(profile.targetRole);
  const roleId = req.roleId ?? (typed && typed !== profile.targetRole ? matchRolePreset(typed) : profileRoleId);
  const fits = (t: string | null | undefined): t is string => Boolean(t?.trim()) && matchRolePreset(t) === roleId;
  const targetRole = fits(typed) ? typed : fits(profile.targetRole) ? profile.targetRole.trim() : rolePreset(roleId).label;
  return { roleId, targetRole };
}

/**
 * Recompute θ (EAP) from every scored item and append to the trajectory. Active items only carry a score in
 * practice (re-submittable coding / conceptual), where the best attempt so far counts right away.
 */
function recomputeTheta(interviewId: string, seq: number): number {
  const interview = getInterviewRow(interviewId);
  const state = readEngineState(interview);
  const responses = loadItems(interviewId)
    .filter((i) => i.score != null)
    .map((i) => ({ ...itemParams(i.kind, i.difficulty), score: i.score ?? 0 }));
  const theta = round(estimateTheta(responses, state.priorMean, 1).theta, 3);
  const history = [...(interview.thetaHistory ?? []).filter((h) => h.seq !== seq), { seq, theta }].sort(
    (a, b) => a.seq - b.seq,
  );
  db.update(schema.interviews).set({ theta, thetaHistory: history }).where(eq(schema.interviews.id, interviewId)).run();
  return theta;
}

/** Store a grade atomically; false when the item was no longer active (lost a race). */
function persistGrade(
  interview: Interview,
  item: InterviewItem,
  graded: GradeResult,
  response: ItemResponse,
): boolean {
  return db.transaction((tx) => {
    const res = tx
      .update(schema.interviewItems)
      .set({
        status: "submitted",
        response,
        evaluation: graded.evaluation,
        score: graded.score,
        submittedAt: new Date().toISOString(),
        draft: response.kind === "coding" || response.kind === "conceptual" ? response : item.draft,
      })
      .where(and(eq(schema.interviewItems.id, item.id), eq(schema.interviewItems.status, "active")))
      .run();
    if (res.changes !== 1) return false;
    if (graded.codeRun) {
      tx.insert(schema.codeRuns)
        .values({
          id: newId("run_"),
          interviewId: interview.id,
          itemId: item.id,
          kind: "submit",
          language: graded.codeRun.language,
          code: graded.codeRun.code,
          result: graded.codeRun.result,
        })
        .run();
    }
    return true;
  });
}

/**
 * Practice coding / conceptual attempt: the item stays active (the candidate may keep improving it, ask for
 * hints or the solution); the best attempt's evaluation + score are kept, the draft follows the latest one.
 */
function persistPracticeAttempt(interview: Interview, item: InterviewItem, graded: GradeResult, response: ItemResponse): boolean {
  const better = graded.score >= (item.score ?? -1);
  return db.transaction((tx) => {
    const res = tx
      .update(schema.interviewItems)
      .set({
        draft: response,
        ...(better
          ? { response, evaluation: graded.evaluation, score: graded.score, submittedAt: new Date().toISOString() }
          : {}),
      })
      .where(and(eq(schema.interviewItems.id, item.id), eq(schema.interviewItems.status, "active")))
      .run();
    if (res.changes !== 1) return false;
    if (graded.codeRun) {
      tx.insert(schema.codeRuns)
        .values({
          id: newId("run_"),
          interviewId: interview.id,
          itemId: item.id,
          kind: "submit",
          language: graded.codeRun.language,
          code: graded.codeRun.code,
          result: graded.codeRun.result,
        })
        .run();
    }
    return true;
  });
}

async function gradeResponse(interview: Interview, item: InterviewItem, response: ItemResponse): Promise<GradeResult> {
  const inst = item.instance;
  if (inst.kind === "mcq" && response.kind === "mcq") {
    if (!Number.isInteger(response.choiceIndex) || response.choiceIndex < 0 || response.choiceIndex >= inst.options.length) {
      throw badRequest("Pick one of the options");
    }
    return gradeMcq(inst, response.choiceIndex, item.startedAt);
  }
  if (inst.kind === "coding" && response.kind === "coding") {
    if (!response.code.trim()) throw badRequest("Write some code before submitting");
    return gradeCoding(inst, response.language, response.code);
  }
  if (inst.kind === "conceptual" && response.kind === "conceptual") {
    return gradeConceptual({ interviewId: interview.id, itemId: item.id, instance: inst, typed: response.text });
  }
  throw badRequest(`Expected a ${item.kind} response`);
}

// ───────────── create / list / state ─────────────

export async function createInterview(user: User, req: CreateInterviewRequest): Promise<{ id: string }> {
  const profile = getProfile(user.id);
  const mode = req.mode;
  const practice = mode === "practice";
  if (practice && !req.practice) throw badRequest("Pick a level and question types to practice.");
  finalizeStaleSessions(user.id);
  const { roleId, targetRole } = resolveRole(profile, req);
  // practice is untimed (0); durationMin is ignored for it
  const durationMin = practice ? 0 : Math.round(req.durationMin ?? INTERVIEW_MODES[mode].defaultDurationMin);
  const settings = practice ? (req.practice ?? null) : null;
  const language = req.language ?? profile.preferredLanguage;
  const cp = candidateProfileFor(profile, { roleId, targetRole });
  const slots = buildPlan(mode, durationMin, cp, roleId);
  const levelPrior = PRIOR_MEAN[profile.experienceLevel] ?? 0;
  // practice picks up where the candidate's last session for this role left off
  const priorMean = practice ? (latestRoleTheta(user.id, roleId) ?? levelPrior) : levelPrior;
  const id = newId("iv_");
  const history = userHistory(user.id, null);

  let resumeSet: EngineState["resumeSet"] = [];
  if (mode === "resume") {
    const gen = generationContext({
      userId: user.id,
      profile,
      targetRole,
      roleId,
      language,
      cp,
      avoidTitles: history.avoidTitles,
      theta: priorMean,
    });
    const { difficulty: _d, focusTags: _f, ...base } = gen;
    void _d;
    void _f;
    resumeSet = await buildResumeSet({ count: slots.length, cp, base, theta: priorMean, key: id.slice(3, 11) });
  } else if (mode === "behavioral") {
    // STAR questions from the story bank + role (prep module; deterministic offline fallback). Imported lazily:
    // prep builds on the engine, so a static import would be circular.
    const { buildBehavioralSet } = await import("@/server/prep/behavioral");
    const questions = await buildBehavioralSet({ userId: user.id, roleId, count: slots.length }).catch((err: unknown) => {
      console.warn(`[engine] behavioral set failed: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    });
    const reason = `A question ${rolePreset(roleId).label} interviews often include.`;
    resumeSet = questions.map((question) => ({ question, source: "engine" as const, anchor: null, reason }));
  }

  const state: EngineState = {
    v: 1,
    seed: hash32(id),
    slots,
    priorMean,
    recentBankIds: history.recentBankIds,
    anchorsUsed: [],
    resumeSet,
    selections: [],
    reserved: [],
    ...(practice ? { practice: { mixSince: 0 } } : {}),
    begunAt: null,
  };
  const theta0 = round(priorMean, 3);
  db.transaction((tx) => {
    // Tidy up: keep only the newest few active sessions.
    const active = tx
      .select({ id: schema.interviews.id })
      .from(schema.interviews)
      .where(and(eq(schema.interviews.userId, user.id), eq(schema.interviews.status, "active")))
      .orderBy(desc(schema.interviews.startedAt))
      .all();
    const stale = active.slice(MAX_ACTIVE - 1).map((r) => r.id);
    if (stale.length) {
      tx.update(schema.interviews)
        .set({ status: "abandoned", endedAt: new Date().toISOString() })
        .where(inArray(schema.interviews.id, stale))
        .run();
    }
    tx.insert(schema.interviews)
      .values({
        id,
        userId: user.id,
        mode,
        status: "active",
        targetRole,
        roleId,
        durationMin,
        settings,
        language,
        plan: slots.map((s) => s.kind),
        theta: theta0,
        thetaHistory: [{ seq: 0, theta: theta0 }],
        engineState: engineStateColumn(state),
      })
      .run();
  });

  const interview = getInterviewRow(id);
  const ctx = buildPrepContext({ interview, state, profile, cp });
  let first: InterviewItem | null;
  try {
    if (practice) {
      first = await materializePractice(ctx, { first: true });
    } else {
      // Coding problems take 40–120 s to generate: start the first one (d-1/d/d+1 spread) right away, so it is
      // ready by the time the warm-up question is done.
      const firstCoding = slots.findIndex((s, i) => i > 0 && s.kind === "coding");
      if (firstCoding > 0) kickSlot(ctx, firstCoding, { spread: true });
      first = await materializeNext(ctx);
    }
  } catch (err) {
    db.delete(schema.interviews).where(eq(schema.interviews.id, id)).run();
    throw err;
  }
  if (!first) {
    db.delete(schema.interviews).where(eq(schema.interviews.id, id)).run();
    throw new HttpError(503, "No questions are available for this mode right now. Please try another mode.");
  }
  // The clock starts once the first question is ready (generation time isn't the candidate's time).
  const startedAt = new Date().toISOString();
  db.update(schema.interviews).set({ startedAt }).where(eq(schema.interviews.id, id)).run();
  db.update(schema.interviewItems).set({ startedAt }).where(eq(schema.interviewItems.id, first.id)).run();
  if (practice) {
    // lookahead: the next few items start generating now (the first coding problem among them)
    prefetchPractice(id);
  } else {
    // The fast kinds (MCQ, conceptual) for the rest of the plan generate in parallel in the background.
    ctx.state = readEngineState(getInterviewRow(id));
    ctx.state.slots.forEach((s, i) => {
      if (i > 1 && s.kind !== "coding") kickSlot(ctx, i);
    });
  }
  warmPoolDuringInterview(user.id, warmOpts(getInterviewRow(id)));
  return { id };
}

/** Background pool top-up for the session's role (and, in practice, its topics / level). */
function warmOpts(interview: Interview): Parameters<typeof warmPoolDuringInterview>[1] {
  const roleId = roleOf(interview);
  const s = interview.mode === "practice" ? interview.settings : null;
  if (!s) return { roleId };
  return { roleId, topics: s.topics, difficulty: practiceBand("conceptual", s.difficulty, interview.theta).target };
}

// ───────────── begin / stale sessions ─────────────

/**
 * POST /begin: the candidate pressed Begin. The first call on a session with nothing answered moves the clock's
 * start (and the current item's) to now — the lobby / Begin overlay isn't the candidate's time. Idempotent.
 * Also returns the current item in full (the room state withholds it until Begin in timed sessions).
 */
export function beginInterview(
  userId: string,
  interviewId: string,
): { startedAt: string; currentItem: InterviewItemView | null } {
  const interview = getOwnedInterview(userId, interviewId);
  const state = readEngineState(interview);
  const current = () => {
    const row = interview.status === "active" ? loadItems(interviewId).find((i) => i.status === "active") : undefined;
    return row ? toItemView(row) : null;
  };
  if (interview.status !== "active" || state.begunAt) return { startedAt: interview.startedAt, currentItem: current() };
  const items = loadItems(interviewId);
  const answered = items.some((i) => i.status !== "active" || i.evaluation != null);
  const now = new Date().toISOString();
  if (answered) {
    patchEngineState(interviewId, (s) => ({ ...s, begunAt: s.begunAt ?? now }));
    return { startedAt: interview.startedAt, currentItem: current() };
  }
  db.transaction((tx) => {
    tx.update(schema.interviews).set({ startedAt: now }).where(eq(schema.interviews.id, interviewId)).run();
    tx.update(schema.interviewItems)
      .set({ startedAt: now })
      .where(and(eq(schema.interviewItems.interviewId, interviewId), eq(schema.interviewItems.status, "active")))
      .run();
  });
  patchEngineState(interviewId, (s) => ({ ...s, begunAt: now }));
  return { startedAt: now, currentItem: current() };
}

/**
 * The current item as the session ends: in practice, an answered item counts as submitted (its best attempt
 * stands); a spoken conceptual answer is graded (the room doesn't submit those — /next or this is the only
 * grader). Anything else stays active for the caller to skip. No lock: callers serialize.
 */
async function settleActive(interview: Interview): Promise<void> {
  const active = loadItems(interview.id).find((i) => i.status === "active");
  if (!active) return;
  if (interview.mode === "practice" && active.evaluation != null) {
    const res = db
      .update(schema.interviewItems)
      .set({ status: "submitted" })
      .where(and(eq(schema.interviewItems.id, active.id), eq(schema.interviewItems.status, "active")))
      .run();
    if (res.changes === 1) recomputeTheta(interview.id, active.seq);
    return;
  }
  await gradeSpokenAnswer(interview, active);
}

/** Before a session is completed (finish route): settle the current item. Call before `completeInterview`. */
export function settleActiveItem(interview: Interview): Promise<void> {
  return withLock(interview.id, () => settleActive(interview));
}

/**
 * Resolves once a session completed in the background has settled its last item (the report waits for it,
 * so a spoken last answer is in the report). Resolves immediately when nothing is pending.
 */
export function settledInBackground(interviewId: string): Promise<void> {
  return engineGlobals.settling.get(interviewId) ?? Promise.resolve();
}

/**
 * Complete a stale session now with `endedAt` = when it really ended (same effect as the finish route): the
 * status changes right away; the current item is settled (a spoken conceptual answer is graded — async), the
 * rest skipped, then the report is built in the background. The report module is loaded lazily so the engine
 * never depends on it at import time.
 */
function finishInBackground(interview: Interview, endedAt: string): void {
  const res = db
    .update(schema.interviews)
    .set({ status: "completed", endedAt })
    .where(and(eq(schema.interviews.id, interview.id), eq(schema.interviews.status, "active")))
    .run();
  if (res.changes !== 1) return;
  const { settling } = engineGlobals;
  const job = settleActive(interview)
    .catch((err: unknown) => console.warn(`[engine] settling ${interview.id} failed, skipping its last item: ${errorMessage(err)}`))
    .then(() => {
      db.update(schema.interviewItems)
        .set({ status: "skipped" })
        .where(and(eq(schema.interviewItems.interviewId, interview.id), eq(schema.interviewItems.status, "active")))
        .run();
    })
    .finally(() => {
      if (settling.get(interview.id) === job) settling.delete(interview.id);
    });
  settling.set(interview.id, job);
  void job
    .then(() => import("@/server/report"))
    .then((report) => report.ensureReport(interview.id))
    .catch((err: unknown) => {
      console.error(`[engine] report for stale session ${interview.id} failed (will retry lazily):`, err);
    });
}

/** The current item is a conceptual question with a spoken (or typed-draft) answer worth grading. */
function hasSpokenAnswer(interviewId: string): boolean {
  const active = loadItems(interviewId).find((i) => i.status === "active");
  if (!active || active.instance.kind !== "conceptual") return false;
  const typed = active.draft?.kind === "conceptual" ? active.draft.text : "";
  return conceptualAnswer(interviewId, active.id, typed).split(/\s+/).filter(Boolean).length >= 3;
}

/** When a timed session's clock runs out (ISO). */
function clockEndIso(interview: Interview): string {
  return new Date(Date.parse(interview.startedAt) + interview.durationMin * 60_000).toISOString();
}

/**
 * Timed sessions are enforced server-side: past the clock (+ a short grace for requests already in flight)
 * the session is completed now (report in the background) and the action refused.
 */
function assertClockRunning(interview: Interview): void {
  if (interview.status !== "active" || !timeUp(interview, NEXT_GRACE_MS)) return;
  finishInBackground(interview, clockEndIso(interview));
  throw conflict("Time's up — this interview has ended. Your answers so far are saved.");
}

/** Finalize one stale active session. True when its status changed. */
function finalizeIfStale(interview: Interview): boolean {
  if (interview.status !== "active") return false;
  const now = Date.now();
  if (interview.durationMin > 0) {
    const end = Date.parse(interview.startedAt) + interview.durationMin * 60_000;
    if (now < end + EXPIRE_GRACE_MS) return false;
    // time ran out long ago (the room would have finished it): complete it + build the report, unless the
    // candidate never even started
    if (!readEngineState(interview).begunAt && answeredCount(interview.id) === 0) abandon(interview.id);
    else finishInBackground(interview, new Date(end).toISOString());
    return true;
  }
  const last = lastActivityAt(interview);
  if (now - last < PRACTICE_IDLE_MS) return false;
  // idle practice: keep the work (completed + report) when anything was answered (a spoken answer on the
  // current question counts — it is graded on the way out), else just drop it
  if (answeredCount(interview.id) > 0 || hasSpokenAnswer(interview.id)) finishInBackground(interview, new Date(last).toISOString());
  else abandon(interview.id);
  return true;
}

function abandon(interviewId: string): void {
  db.update(schema.interviews)
    .set({ status: "abandoned", endedAt: new Date().toISOString() })
    .where(and(eq(schema.interviews.id, interviewId), eq(schema.interviews.status, "active")))
    .run();
}

/**
 * Lazily finalize the user's stale sessions: timed ones past their end + grace are completed (report built in
 * the background); untimed practice idle for ~2 h is completed (or abandoned when nothing was answered).
 * Called when listing / opening sessions and before creating one; the dashboard should call it too.
 */
export function finalizeStaleSessions(userId: string): void {
  try {
    const active = db
      .select()
      .from(schema.interviews)
      .where(and(eq(schema.interviews.userId, userId), eq(schema.interviews.status, "active")))
      .all();
    for (const iv of active) finalizeIfStale(iv);
  } catch (err) {
    console.warn(`[engine] finalizing stale sessions for ${userId} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function listInterviews(userId: string): InterviewSummary[] {
  finalizeStaleSessions(userId);
  const rows = db
    .select()
    .from(schema.interviews)
    .where(eq(schema.interviews.userId, userId))
    .orderBy(desc(schema.interviews.startedAt))
    .all();
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const counts = new Map(
    db
      .select({ interviewId: schema.interviewItems.interviewId, n: count() })
      .from(schema.interviewItems)
      .where(inArray(schema.interviewItems.interviewId, ids))
      .groupBy(schema.interviewItems.interviewId)
      .all()
      .map((r) => [r.interviewId, r.n]),
  );
  const overall = new Map(
    db
      .select({
        interviewId: schema.reports.interviewId,
        overall: sql<number | null>`json_extract(${schema.reports.data}, '$.overall')`,
      })
      .from(schema.reports)
      .where(inArray(schema.reports.interviewId, ids))
      .all()
      .map((r) => [r.interviewId, r.overall]),
  );
  const practiceStats = practiceStatsFor(rows.filter((r) => r.mode === "practice").map((r) => r.id));
  return rows.map((r) => {
    const score = overall.get(r.id);
    const ps = practiceStats.get(r.id);
    return {
      id: r.id,
      mode: r.mode,
      status: r.status,
      targetRole: r.targetRole,
      roleId: roleOf(r),
      practice:
        r.mode === "practice" && r.settings
          ? { difficulty: r.settings.difficulty, solved: ps?.solved ?? 0, attempted: ps?.attempted ?? 0 }
          : null,
      startedAt: r.startedAt,
      endedAt: r.endedAt ?? null,
      itemCount: counts.get(r.id) ?? 0,
      overallScore: typeof score === "number" && Number.isFinite(score) ? score : null,
    };
  });
}

/**
 * Full room state (the room page server component calls this for the initial render). 404 if not owned.
 * `withholdUntilBegin`: a timed session nobody has begun yet gets its question withheld (same shape, no text) —
 * the clock starts at Begin, so the question must not be readable before it (POST /begin returns it).
 */
export async function getInterviewState(
  userId: string,
  interviewId: string,
  opts: { withholdUntilBegin?: boolean } = {},
): Promise<InterviewStateView> {
  let interview = getOwnedInterview(userId, interviewId);
  if (finalizeIfStale(interview)) interview = getOwnedInterview(userId, interviewId);
  const practice = interview.mode === "practice";
  const items = loadItems(interviewId);
  const state = readEngineState(interview);
  const withhold = Boolean(opts.withholdUntilBegin) && interview.status === "active" && interview.durationMin > 0 && !state.begunAt;
  const itemView = (row: InterviewItem) => (withhold && row.status === "active" ? withheldItemView(toItemView(row)) : toItemView(row));
  const turns = db
    .select()
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, interviewId))
    .orderBy(asc(schema.transcriptTurns.createdAt))
    .all();
  const current = items.find((i) => i.status === "active") ?? items[items.length - 1] ?? null;
  const name = getUserById(userId)?.name?.trim() || "Candidate";
  return {
    id: interview.id,
    mode: interview.mode,
    status: interview.status,
    targetRole: interview.targetRole,
    roleId: roleOf(interview),
    durationMin: interview.durationMin,
    timed: interview.durationMin > 0,
    // the effective start (moved to when the candidate pressed Begin)
    startedAt: interview.startedAt,
    endedAt: interview.endedAt ?? null,
    totalItems: practice ? 0 : Math.max(state.slots.length, items.length),
    practice: practice ? (interview.settings ?? null) : null,
    practiceStats: practice ? practiceStatsOf(items) : null,
    items: items.map((i) => ({
      id: i.id,
      seq: i.seq,
      kind: i.kind,
      title: withhold && i.status === "active" ? `Question ${i.seq}` : i.content.title,
      status: i.status,
      score: i.score ?? null,
    })),
    currentItem: current ? itemView(current) : null,
    transcript: turns.map(toTranscriptTurn),
    theta: interview.theta,
    candidate: { name, firstName: firstName(name) },
    preferredLanguage: interview.language,
    capabilities: await getCapabilities(),
  };
}

// ───────────── submit / next / draft ─────────────

export async function submitItem(userId: string, interviewId: string, req: SubmitRequest): Promise<SubmitResponse> {
  return withLock(interviewId, async () => {
    const interview = getOwnedInterview(userId, interviewId);
    if (interview.status !== "active") throw conflict("This interview has already ended");
    assertClockRunning(interview);
    const item = getItemOr404(interviewId, req.itemId);
    if (item.status !== "active") {
      throw conflict(item.status === "submitted" ? "This question was already submitted" : "This question was skipped");
    }
    if (req.response.kind !== item.kind) throw badRequest(`Expected a ${item.kind} response`);
    const graded = await gradeResponse(interview, item, req.response);
    if (interview.mode === "practice") return submitPractice(interview, item, graded, req.response);
    if (!persistGrade(interview, item, graded, req.response)) throw conflict("This question was already submitted");
    const theta = recomputeTheta(interviewId, item.seq);
    const fresh = getInterviewRow(interviewId);
    const state = readEngineState(fresh);
    const served = loadItems(interviewId).length;
    const isLast = served >= state.slots.length || timeUp(fresh, 0);
    if (!isLast) {
      // θ moved: make sure something near the new level is generating for the next slot.
      kickSlot(prepContextFor(fresh), served);
    }
    return { evaluation: toPublicEvaluation(graded.evaluation)!, theta, isLast };
  });
}

/**
 * Practice submit. MCQs close as usual; coding / conceptual stay active so the candidate can keep improving
 * (re-submit, hints, solution) until they move on with `next`. Score = raw × 0.85^hints, capped at 0.2 when
 * the solution / key points were shown first; the item keeps its best attempt. Never the last item.
 */
async function submitPractice(
  interview: Interview,
  item: InterviewItem,
  graded: GradeResult,
  response: ItemResponse,
): Promise<SubmitResponse> {
  const scored: GradeResult = { ...graded, score: practiceScore(graded.score, item.assist) };
  const ok =
    item.kind === "mcq"
      ? persistGrade(interview, item, scored, response)
      : persistPracticeAttempt(interview, item, scored, response);
  if (!ok) throw conflict("This question is no longer active");
  const theta = recomputeTheta(interview.id, item.seq);
  // θ moved: refresh the lookahead at the new level
  prefetchPractice(interview.id);
  return {
    evaluation: toPublicEvaluation(graded.evaluation)!,
    theta,
    isLast: false,
    practiceStats: practiceStatsOf(loadItems(interview.id)),
  };
}

/**
 * A conceptual item answered out loud (≥ 3 words spoken / drafted) is graded and submitted. True when it was;
 * false for other kinds, no answer, a failed grade, or a lost race.
 */
async function gradeSpokenAnswer(interview: Interview, item: InterviewItem): Promise<boolean> {
  if (item.instance.kind !== "conceptual") return false;
  const typed = item.draft?.kind === "conceptual" ? item.draft.text : "";
  if (conceptualAnswer(interview.id, item.id, typed).split(/\s+/).filter(Boolean).length < 3) return false;
  try {
    const raw = await gradeConceptual({ interviewId: interview.id, itemId: item.id, instance: item.instance, typed });
    const graded = interview.mode === "practice" ? { ...raw, score: practiceScore(raw.score, item.assist) } : raw;
    if (!persistGrade(interview, item, graded, { kind: "conceptual", text: typed })) return false;
    recomputeTheta(interview.id, item.seq);
    return true;
  } catch (err) {
    console.warn(`[engine] grading the spoken answer to ${item.id} failed, skipping it: ${errorMessage(err)}`);
    return false;
  }
}

/**
 * Close the active item when moving on: an answered practice item keeps its best attempt; voiced conceptual
 * answers are graded; everything else is skipped (score 0).
 */
async function closeActiveItem(interview: Interview, item: InterviewItem): Promise<void> {
  const practice = interview.mode === "practice";
  if (practice && item.evaluation != null) {
    const res = db
      .update(schema.interviewItems)
      .set({ status: "submitted" })
      .where(and(eq(schema.interviewItems.id, item.id), eq(schema.interviewItems.status, "active")))
      .run();
    if (res.changes === 1) recomputeTheta(interview.id, item.seq);
    return;
  }
  if (await gradeSpokenAnswer(interview, item)) return;
  const res = db
    .update(schema.interviewItems)
    .set({ status: "skipped", score: 0, submittedAt: new Date().toISOString() })
    .where(and(eq(schema.interviewItems.id, item.id), eq(schema.interviewItems.status, "active")))
    .run();
  if (res.changes === 1) recomputeTheta(interview.id, item.seq);
}

export async function nextItem(userId: string, interviewId: string, opts: { itemId?: string } = {}): Promise<NextResponse> {
  return withLock(interviewId, async () => {
    const interview = getOwnedInterview(userId, interviewId);
    if (interview.status !== "active") return { done: true, item: null };
    if (timeUp(interview, NEXT_GRACE_MS)) {
      // the clock ran out: complete the session now (its last spoken answer is still graded on the way out)
      finishInBackground(interview, clockEndIso(interview));
      return { done: true, item: null };
    }
    const practice = interview.mode === "practice";
    const stats = () => (practice ? { practiceStats: practiceStatsOf(loadItems(interviewId)) } : {});
    const active = loadItems(interviewId).find((i) => i.status === "active");
    if (active) {
      const clientIsBehind = opts.itemId !== undefined && opts.itemId !== active.id;
      const justCreated = opts.itemId === undefined && Date.now() - Date.parse(active.startedAt) < FRESH_ITEM_MS && !active.draft;
      if (clientIsBehind || justCreated) return { done: false, item: toItemView(active), ...stats() };
      await closeActiveItem(interview, active);
    }
    const fresh = getInterviewRow(interviewId);
    if (practice) {
      // open-ended: append one slot and serve it fast (≤ 8 s); the lookahead keeps the next ones generating
      const row = await materializePractice(prepContextFor(fresh));
      prefetchPractice(interviewId);
      warmPoolDuringInterview(userId, warmOpts(fresh));
      return row ? { done: false, item: toItemView(row), ...stats() } : { done: true, item: null, ...stats() };
    }
    const state = readEngineState(fresh);
    const items = loadItems(interviewId);
    if (items.length >= state.slots.length || timeUp(fresh, NEXT_GRACE_MS)) return { done: true, item: null };
    const row = await materializeNext(prepContextFor(fresh));
    warmPoolDuringInterview(userId, warmOpts(fresh));
    return row ? { done: false, item: toItemView(row) } : { done: true, item: null };
  });
}

export function saveDraft(userId: string, interviewId: string, body: { itemId: string; draft: ItemResponse }): void {
  const interview = getOwnedInterview(userId, interviewId);
  const item = getItemOr404(interviewId, body.itemId);
  if (body.draft.kind !== item.kind) throw badRequest(`Expected a ${item.kind} draft`);
  // Late autosaves after submit/skip are ignored quietly.
  if (interview.status !== "active" || item.status !== "active") return;
  db.update(schema.interviewItems)
    .set({ draft: body.draft })
    .where(and(eq(schema.interviewItems.id, item.id), eq(schema.interviewItems.status, "active")))
    .run();
}

// ───────────── run ─────────────

function wrapCustomRun(
  r: Awaited<ReturnType<typeof runCustom>>,
  input: string,
  sandbox: RunResult["sandbox"],
): RunResult {
  const status: TestStatus = r.status === "ok" ? "passed" : r.status === "timeout" ? "timeout" : "error";
  return {
    status: r.status,
    compileOutput: r.compileOutput,
    tests: [
      {
        index: 0,
        hidden: false,
        status,
        input,
        expected: "",
        actual: r.stdout,
        stderr: r.stderr || undefined,
        timeMs: r.timeMs,
      },
    ],
    passed: r.status === "ok" ? 1 : 0,
    total: 1,
    maxTimeMs: r.timeMs,
    sandbox,
  };
}

export async function runCode(userId: string, interviewId: string, req: RunRequest): Promise<RunResult> {
  const interview = getOwnedInterview(userId, interviewId);
  if (interview.status !== "active") throw conflict("This interview has already ended");
  assertClockRunning(interview);
  const item = getItemOr404(interviewId, req.itemId);
  if (item.instance.kind !== "coding") throw badRequest("Only coding questions can be run");
  if (item.status !== "active") throw conflict("This question is no longer active");
  const problem = resolveCodingProblem(item.instance);
  if (!problem) throw new HttpError(500, "This coding problem is no longer available");
  const mode = await getRunnerMode();
  if (mode === "unavailable") throw new HttpError(503, RUNNER_UNAVAILABLE);

  const { runsInFlight } = engineGlobals;
  if (runsInFlight.has(item.id)) throw new HttpError(429, "A run is already in progress for this question");
  runsInFlight.add(item.id);
  try {
    saveDraft(userId, interviewId, { itemId: item.id, draft: { kind: "coding", language: req.language, code: req.code } });
    let result: RunResult;
    try {
      if (req.customInput !== undefined) {
        const r = await runCustom({ language: req.language, code: req.code, input: req.customInput, timeLimitMs: problem.timeLimitMs });
        result = wrapCustomRun(r, req.customInput, mode);
      } else {
        let tests: TestCase[] = problem.tests.filter((t) => !t.hidden);
        if (tests.length === 0) tests = problem.examples.map((e) => ({ input: e.input, expected: e.output, hidden: false }));
        result = await runTests({
          language: req.language,
          code: req.code,
          tests,
          timeLimitMs: problem.timeLimitMs,
          // float-output problems (ML numerics) compare with tolerance, like the submit path
          checker: problem.checker,
        });
      }
    } catch (err) {
      console.error(`[engine] run failed for ${item.id}:`, err);
      throw new HttpError(502, "The code runner failed. Please try again in a moment.");
    }
    db.insert(schema.codeRuns)
      .values({
        id: newId("run_"),
        interviewId,
        itemId: item.id,
        kind: "run",
        language: req.language,
        code: req.code,
        result,
      })
      .run();
    return toPublicRunResult(result);
  } finally {
    runsInFlight.delete(item.id);
  }
}
