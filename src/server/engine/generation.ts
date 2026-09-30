import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { GeneratedItemRow, GeneratedPayload, Interview, Profile } from "@/server/db/schema";
import { newId } from "@/server/auth";
import {
  generateCodingProblem,
  generateConceptual,
  generateMcq,
  generationAvailable,
  takeFromPool,
  warmPool,
  type GenerationContext,
} from "@/server/generator";
import { practiceTopic } from "@/lib/roles";
import type { Difficulty, ItemKind, McqCategory, RoleId } from "@/lib/types";
import { thetaToDifficulty } from "./irt";
import type { CandidateProfile } from "./similarity";
import { patchEngineState, roleOf, type SlotSpec } from "./state";
import { errorMessage, unique } from "./util";

/**
 * AI generation as the primary question source. Every generation (background or on demand) runs as a
 * per-interview "job" whose result is inserted into the user's pool (`generated_items`, status "ready")
 * and reserved for the interview via `engineState.engine.reserved`. Selection then takes reserved rows
 * first, so a generation that outlives a wait is never lost — and leftovers stay in the pool for later.
 */

export interface GenJob {
  kind: ItemKind;
  difficulty: Difficulty;
  category?: McqCategory;
  /** project / company / skill to anchor the question on */
  anchor?: string;
  /** practice topic id (src/lib/roles.ts) to generate for */
  topic?: string;
}

/** How long a synchronous `next`/create may wait for a slot (in-flight jobs + up to 2 new attempts). */
export const SYNC_BUDGET_MS: Record<ItemKind, number> = { coding: 300_000, mcq: 60_000, conceptual: 40_000 };
const MAX_SYNC_ATTEMPTS = 2;

interface Inflight {
  job: GenJob;
  promise: Promise<boolean>;
}

const g = globalThis as unknown as { __pmEngineGen?: Map<string, Set<Inflight>> };
const inflight: Map<string, Set<Inflight>> = (g.__pmEngineGen ??= new Map());

// ───────────── generation context ─────────────

/** Bank ids from the user's last few interviews, and titles they've seen (for the generator). */
export function userHistory(
  userId: string,
  excludeInterviewId: string | null,
  lastN = 3,
): { recentBankIds: string[]; avoidTitles: string[] } {
  const past = db
    .select({ id: schema.interviews.id })
    .from(schema.interviews)
    .where(
      excludeInterviewId
        ? and(eq(schema.interviews.userId, userId), ne(schema.interviews.id, excludeInterviewId))
        : eq(schema.interviews.userId, userId),
    )
    .orderBy(desc(schema.interviews.startedAt))
    .limit(12)
    .all()
    .map((r) => r.id);
  const rows = past.length
    ? db
        .select({
          interviewId: schema.interviewItems.interviewId,
          bankId: schema.interviewItems.bankId,
          content: schema.interviewItems.content,
        })
        .from(schema.interviewItems)
        .where(inArray(schema.interviewItems.interviewId, past))
        .all()
    : [];
  const generated = db
    .select({ title: schema.generatedItems.title })
    .from(schema.generatedItems)
    .where(eq(schema.generatedItems.userId, userId))
    .orderBy(desc(schema.generatedItems.createdAt))
    .limit(40)
    .all()
    .map((r) => r.title);
  const recentSet = new Set(past.slice(0, lastN));
  return {
    recentBankIds: unique(rows.filter((r) => recentSet.has(r.interviewId)).map((r) => r.bankId)),
    avoidTitles: unique([...rows.map((r) => r.content.title), ...generated]).slice(0, 80),
  };
}

export function generationContext(o: {
  userId: string;
  profile: Profile;
  targetRole: string;
  roleId: RoleId;
  language: Interview["language"];
  cp: CandidateProfile;
  avoidTitles: string[];
  theta: number;
  topic?: string;
}): GenerationContext {
  return {
    userId: o.userId,
    profile: o.profile.resume ?? null,
    targetRole: o.targetRole,
    roleId: o.roleId,
    ...(o.topic ? { topic: o.topic } : {}),
    experienceLevel: o.profile.experienceLevel,
    focusTags: unique([...o.cp.focusTags, ...o.cp.topTags]).slice(0, 10),
    difficulty: thetaToDifficulty(o.theta),
    avoidTitles: o.avoidTitles,
    preferredLanguage: o.language,
  };
}

/** Fresh context for a job (avoidTitles re-read so parallel/sequential jobs see earlier results). */
export function jobContext(interview: Interview, profile: Profile, cp: CandidateProfile): Omit<GenerationContext, "difficulty"> {
  const ctx = generationContext({
    userId: interview.userId,
    profile,
    targetRole: interview.targetRole,
    roleId: roleOf(interview),
    language: interview.language,
    cp,
    avoidTitles: userHistory(interview.userId, null).avoidTitles,
    theta: interview.theta,
  });
  const { difficulty: _d, ...rest } = ctx;
  void _d;
  return rest;
}

// ───────────── jobs ─────────────

function rowFromPayload(payload: GeneratedPayload): { id: string; difficulty: Difficulty; title: string; tags: string[]; category: McqCategory | null } | null {
  switch (payload.kind) {
    case "coding":
      return { id: payload.problem.id, difficulty: payload.problem.difficulty, title: payload.problem.title, tags: payload.problem.tags, category: null };
    case "conceptual":
      return { id: payload.question.id, difficulty: payload.question.difficulty, title: payload.question.title, tags: payload.question.tags, category: null };
    case "mcq":
      return null; // difficulty comes from the job
  }
}

async function generatePayload(ctx: GenerationContext, job: GenJob): Promise<GeneratedPayload | null> {
  switch (job.kind) {
    case "coding": {
      const problem = await generateCodingProblem(ctx);
      return problem ? { kind: "coding", problem } : null;
    }
    case "mcq": {
      const category = job.category ?? "dsa";
      const mcq = await generateMcq({ ...ctx, category });
      return mcq ? { kind: "mcq", category, title: mcq.title, topics: mcq.topics, tags: mcq.tags, instance: mcq.instance } : null;
    }
    case "conceptual": {
      const question = await generateConceptual(ctx);
      return question ? { kind: "conceptual", question } : null;
    }
  }
}

/** Insert a generated item into the user's pool as ready and reserve it for the interview. */
function insertReserved(
  interviewId: string,
  userId: string,
  payload: GeneratedPayload,
  job: GenJob,
  roleId: RoleId | null,
): string {
  const meta = rowFromPayload(payload) ?? {
    id: `gen:${newId()}`,
    difficulty: job.difficulty,
    title: payload.kind === "mcq" ? payload.title : "Question",
    tags: payload.kind === "mcq" ? payload.tags : [],
    category: payload.kind === "mcq" ? payload.category : null,
  };
  db.insert(schema.generatedItems)
    .values({
      id: meta.id,
      userId,
      roleId,
      topic: job.topic ?? null,
      kind: payload.kind,
      difficulty: meta.difficulty,
      tags: meta.tags,
      category: meta.category,
      title: meta.title,
      data: payload,
      status: "ready",
      // generator pool convention: ready + usedInInterviewId = reserved for that interview while it's active
      usedInInterviewId: interviewId,
    })
    .onConflictDoNothing()
    .run();
  try {
    patchEngineState(interviewId, (s) => ({ ...s, reserved: unique([...s.reserved, meta.id]) }));
  } catch {
    // interview gone (e.g. creation failed) — the item simply stays in the user's pool
  }
  return meta.id;
}

function describe(job: GenJob): string {
  return `${job.kind}${job.category ? `/${job.category}` : ""} d${job.difficulty}${job.topic ? ` #${job.topic}` : ""}${job.anchor ? ` @${job.anchor}` : ""}`;
}

/** Context for one job: a practice topic's tags lead the focus tags so the generator stays on topic. */
function jobGenerationContext(base: Omit<GenerationContext, "difficulty">, job: GenJob): GenerationContext {
  const topic = job.topic ? practiceTopic(job.topic) : null;
  return {
    ...base,
    difficulty: job.difficulty,
    anchor: job.anchor,
    ...(topic ? { topic: topic.id, focusTags: unique([...topic.tags, ...base.focusTags]).slice(0, 10) } : {}),
  };
}

/** Start one generation job for the interview (tracked so waits and dedupe can see it). */
export function startJob(interview: Interview, base: Omit<GenerationContext, "difficulty">, job: GenJob): Promise<boolean> {
  const set = inflight.get(interview.id) ?? new Set<Inflight>();
  inflight.set(interview.id, set);
  const started = Date.now();
  let entry: Inflight | null = null;
  const promise = (async () => {
    try {
      const payload = await generatePayload(jobGenerationContext(base, job), job);
      if (!payload) {
        console.warn(`[engine] generation ${describe(job)} for ${interview.id} failed after ${Date.now() - started} ms`);
        return false;
      }
      const id = insertReserved(interview.id, interview.userId, payload, job, base.roleId ?? null);
      console.log(`[engine] generated ${describe(job)} for ${interview.id} in ${Date.now() - started} ms → ${id}`);
      return true;
    } catch (err) {
      console.warn(`[engine] generation ${describe(job)} for ${interview.id} threw: ${errorMessage(err)}`);
      return false;
    } finally {
      if (entry) set.delete(entry);
      if (set.size === 0 && inflight.get(interview.id) === set) inflight.delete(interview.id);
    }
  })();
  entry = { job, promise };
  set.add(entry);
  return entry.promise;
}

function matches(job: GenJob, kind: ItemKind, category: McqCategory | undefined, target: Difficulty, exact: boolean): boolean {
  if (job.kind !== kind) return false;
  if (kind === "mcq" && category && job.category !== category) return false;
  return exact ? job.difficulty === target : Math.abs(job.difficulty - target) <= 1;
}

function inflightMatching(interviewId: string, kind: ItemKind, category: McqCategory | undefined, target: Difficulty, exact = false): Inflight[] {
  return [...(inflight.get(interviewId) ?? [])].filter((f) => matches(f.job, kind, category, target, exact));
}

/** Jobs currently generating for the interview (practice lookahead counts them). */
export function inflightJobs(interviewId: string): GenJob[] {
  return [...(inflight.get(interviewId) ?? [])].map((f) => f.job);
}

/** Ready rows reserved for the interview (generated for it, not yet served). */
export function reservedRows(interviewId: string): GeneratedItemRow[] {
  return reservedReady(interviewId, readReserved(interviewId));
}

function reservedReady(interviewId: string, reservedIds: string[]): GeneratedItemRow[] {
  if (reservedIds.length === 0) return [];
  return db
    .select()
    .from(schema.generatedItems)
    .where(and(inArray(schema.generatedItems.id, reservedIds), eq(schema.generatedItems.status, "ready")))
    .all();
}

function readReserved(interviewId: string): string[] {
  const row = db
    .select({ engineState: schema.interviews.engineState })
    .from(schema.interviews)
    .where(eq(schema.interviews.id, interviewId))
    .get();
  const engine = row?.engineState?.engine as { reserved?: unknown } | undefined;
  return Array.isArray(engine?.reserved) ? (engine.reserved as string[]) : [];
}

function rowMatches(r: GeneratedItemRow, kind: ItemKind, category: McqCategory | undefined, target: Difficulty, exact: boolean): boolean {
  if (r.kind !== kind) return false;
  if (kind === "mcq" && category && r.category !== category) return false;
  return exact ? r.difficulty === target : Math.abs(r.difficulty - target) <= 1;
}

/** Extra constraints for practice slots: an explicit difficulty band and a row filter (topic fit). */
export interface RowFilter {
  lo?: number;
  hi?: number;
  accept?: (row: GeneratedItemRow) => boolean;
  /** rows generated for this topic rank first */
  preferTopic?: string;
  /** MCQ: any category will do (`accept` decides what fits) */
  anyCategory?: boolean;
}

function rowFits(r: GeneratedItemRow, slot: SlotSpec, target: Difficulty, f: RowFilter | undefined): boolean {
  if (f?.lo !== undefined || f?.hi !== undefined) {
    if (r.kind !== slot.kind) return false;
    if (slot.kind === "mcq" && slot.category && !f.anyCategory && r.category !== slot.category) return false;
    if (r.difficulty < (f.lo ?? 1) || r.difficulty > (f.hi ?? 5)) return false;
  } else if (!rowMatches(r, slot.kind, slot.category, target, false)) return false;
  return f?.accept ? f.accept(r) : true;
}

/** Take the closest reserved (ready) row for this slot, marking it used. */
export function takeReserved(
  interviewId: string,
  slot: SlotSpec,
  target: Difficulty,
  usedIds: Set<string>,
  filter?: RowFilter,
): GeneratedItemRow | null {
  const topicRank = (r: GeneratedItemRow) => (filter?.preferTopic && r.topic === filter.preferTopic ? 0 : 1);
  const rows = reservedReady(interviewId, readReserved(interviewId))
    .filter((r) => rowFits(r, slot, target, filter) && !usedIds.has(r.id))
    .sort(
      (a, b) =>
        topicRank(a) - topicRank(b) ||
        Math.abs(a.difficulty - target) - Math.abs(b.difficulty - target) ||
        a.createdAt.localeCompare(b.createdAt),
    );
  for (const row of rows) {
    const res = db
      .update(schema.generatedItems)
      .set({ status: "used", usedInInterviewId: interviewId })
      .where(and(eq(schema.generatedItems.id, row.id), eq(schema.generatedItems.status, "ready")))
      .run();
    if (res.changes === 1) return { ...row, status: "used", usedInInterviewId: interviewId };
  }
  return null;
}

/** The user's shared pool (items generated outside this interview), ±1 difficulty. */
export function takeFromUserPool(
  interview: Interview,
  cp: CandidateProfile,
  slot: SlotSpec,
  target: Difficulty,
): GeneratedItemRow | null {
  try {
    const topic = slot.topic ? practiceTopic(slot.topic) : null;
    return takeFromPool({
      userId: interview.userId,
      kind: slot.kind,
      difficulty: target,
      preferTags: unique([...(topic?.tags ?? []), ...cp.focusTags, ...cp.topTags]).slice(0, 12),
      category: slot.kind === "mcq" ? slot.category : undefined,
      interviewId: interview.id,
      roleId: roleOf(interview),
      ...(slot.topic ? { topic: slot.topic } : {}),
    });
  } catch (err) {
    console.warn(`[engine] takeFromPool failed: ${errorMessage(err)}`);
    return null;
  }
}

/**
 * On-demand generation for a slot: waits for matching in-flight jobs, starts new ones when none is
 * running (at most 2 per call), and returns the first reserved row that fits. Null when the budget
 * runs out or generation failed twice — the caller then degrades to the curated bank.
 */
export async function obtainGenerated(o: {
  interview: Interview;
  base: Omit<GenerationContext, "difficulty">;
  slot: SlotSpec;
  target: Difficulty;
  anchor?: string;
  usedIds: Set<string>;
  budgetMs?: number;
  /** practice: difficulty band + topic fit for reserved rows, and which in-flight jobs are worth waiting for */
  filter?: RowFilter;
  acceptJob?: (job: GenJob) => boolean;
}): Promise<GeneratedItemRow | null> {
  const { interview, slot, target } = o;
  if (!(await generationAvailable(slot.kind))) {
    console.error(`[engine] generation unavailable for ${slot.kind} (LLM off or sandbox missing)`);
    return null;
  }
  const deadline = Date.now() + (o.budgetMs ?? SYNC_BUDGET_MS[slot.kind]);
  let attempts = 0;
  for (;;) {
    const row = takeReserved(interview.id, slot, target, o.usedIds, o.filter);
    if (row) return row;
    const pending = () =>
      inflightMatching(interview.id, slot.kind, o.filter?.anyCategory ? undefined : slot.category, target).filter(
        (f) => !o.acceptJob || o.acceptJob(f.job),
      );
    let waiting = pending();
    if (waiting.length === 0) {
      if (attempts >= MAX_SYNC_ATTEMPTS) return null;
      attempts++;
      void startJob(interview, o.base, {
        kind: slot.kind,
        difficulty: target,
        category: slot.category,
        anchor: o.anchor,
        ...(slot.topic ? { topic: slot.topic } : {}),
      });
      waiting = pending();
    }
    const left = deadline - Date.now();
    if (left <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      ...waiting.map((w) => w.promise),
      new Promise<void>((resolve) => (timer = setTimeout(resolve, left))),
    ]);
    clearTimeout(timer);
  }
}

/**
 * Fire-and-forget background generation. `exact` jobs are skipped only when an item of exactly that
 * difficulty is reserved/in flight (used for the d-1/d/d+1 spread); otherwise anything within ±1 counts.
 */
export function kickJobs(
  interview: Interview,
  base: Omit<GenerationContext, "difficulty">,
  jobs: (GenJob & { exact?: boolean })[],
): void {
  const reserved = reservedReady(interview.id, readReserved(interview.id));
  for (const job of jobs) {
    const exact = job.exact ?? false;
    if (reserved.some((r) => rowMatches(r, job.kind, job.category, job.difficulty, exact))) continue;
    if (inflightMatching(interview.id, job.kind, job.category, job.difficulty, exact).length) continue;
    void startJob(interview, base, job);
  }
}

/** Pool top-up while an interview runs — non-coding only, so the process-wide coding queue stays free for it. */
export function warmPoolDuringInterview(
  userId: string,
  opts: { roleId: RoleId; topics?: string[]; difficulty?: Difficulty },
): void {
  try {
    warmPool(userId, { kinds: ["conceptual", "mcq"], roleId: opts.roleId, topics: opts.topics, difficulty: opts.difficulty });
  } catch (err) {
    console.warn(`[engine] warmPool failed: ${errorMessage(err)}`);
  }
}

/** Test/diagnostic helper: number of in-flight jobs for an interview. */
export function inflightCount(interviewId: string): number {
  return inflight.get(interviewId)?.size ?? 0;
}
