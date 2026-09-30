import "server-only";
import { and, eq, gte, isNull, lte, ne, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db, schema } from "../db";
import { llmEnabled } from "../llm";
import { getProfile } from "../queries";
import type { GeneratedItemRow, GeneratedPayload } from "../db/schema";
import type { Difficulty, McqCategory, RoleId } from "@/lib/types";
import { DEFAULT_ROLE_ID, practiceTopic, rolePreset, type PracticeTopic } from "@/lib/roles";
import { CS_MCQ_CATEGORIES, MCQ_CATEGORY_TAGS } from "./catalog";
import { generateCodingDetailed, withCodingSlot } from "./coding";
import { generateConceptualDetailed } from "./conceptual";
import { candidateTags, contextForUser, contextRole, profileRole, seenTitles } from "./context";
import { generateMcqDetailed, mcqCategoryFor } from "./mcq";
import { spendGeneration } from "./budget";
import { sandboxAvailable } from "./sandbox";
import type { GeneratedKind, GenerationContext } from "./types";
import { clampDifficulty, errorMessage, log, secs, shuffled, unique } from "./util";

/*
 * Per-user pool of verified generated items (`generated_items`).
 *
 *   status "ready", usedInInterviewId NULL  → free for any interview of the user
 *   status "ready", usedInInterviewId = X   → RESERVED for interview X (pre-generated for it) while X is active;
 *                                             once X is no longer active the row is free again
 *   status "used",  usedInInterviewId = X   → served in interview X
 *
 * Every row is stamped with the role preset it was generated for (role_id; NULL on old rows = "swe") and,
 * in practice, the practice topic (topic). Take / reserve / top-up filter by role when one is given; the
 * topic is a ranking preference (exact topic first), or a filter with `topicStrict`.
 */

/** Ready items per user and role never exceed this (background top-ups stop there). */
export const POOL_CAP = 20;
/** Ready items per user across all roles. */
export const POOL_CAP_TOTAL = 48;
/** Give up on a slot for this warm run after this many failed attempts. */
const MAX_SLOT_FAILURES = 2;

export interface SlotRequest {
  kind: GeneratedKind;
  difficulty: Difficulty;
  /** MCQ category (kind "mcq"; default: from the practice topic / role) */
  category?: McqCategory;
  /** practice topic id (src/lib/roles.ts) to generate for */
  topic?: string;
}

/** The role a row belongs to (rows from before roles existed count as the default). */
function rowRole(row: Pick<GeneratedItemRow, "roleId">): RoleId {
  return row.roleId ?? DEFAULT_ROLE_ID;
}

/** SQL condition: rows generated for `roleId` (NULL role_id counts as the default role). */
function roleCond(roleId: RoleId) {
  const t = schema.generatedItems;
  return roleId === DEFAULT_ROLE_ID ? or(isNull(t.roleId), eq(t.roleId, roleId)) : eq(t.roleId, roleId);
}

/**
 * How well a row fits a wanted practice topic: 0 = generated for it (or no topic wanted), 1 = shares the
 * topic's tags, 2 = a generic row, 3 = generated for another topic.
 */
function topicRank(row: Pick<GeneratedItemRow, "topic" | "tags">, topic: string | undefined): number {
  if (!topic || row.topic === topic) return 0;
  const tags = practiceTopic(topic)?.tags ?? [];
  if (row.tags.some((t) => (tags as string[]).includes(t))) return 1;
  return row.topic == null ? 2 : 3;
}

// ───────────────────────────── in-flight generations (for awaitPoolItem) ─────────────────────────────

interface Inflight {
  userId: string;
  kind: GeneratedKind;
  category: McqCategory | null;
  roleId: RoleId;
  topic: string | null;
  /** interview the result is reserved for (null → free pool) */
  reservedFor: string | null;
  done: Promise<unknown>;
}

interface PoolGlobals {
  running: Map<string, Promise<void>>;
  /** warmPool was called again while a run was in flight → run these afterwards (one per role + topics) */
  queued: Map<string, Map<string, WarmOpts | undefined>>;
  inflight: Set<Inflight>;
}

const g = ((globalThis as unknown as { __pmGenPool?: PoolGlobals }).__pmGenPool ??= {
  running: new Map(),
  queued: new Map(),
  inflight: new Set(),
});
g.inflight ??= new Set();
g.queued ??= new Map();

function track<T>(entry: Omit<Inflight, "done">, work: Promise<T>): Promise<T> {
  const item: Inflight = { ...entry, done: work };
  g.inflight.add(item);
  void work.then(
    () => g.inflight.delete(item),
    () => g.inflight.delete(item),
  );
  return work;
}

// ───────────────────────────── producing + storing one item ─────────────────────────────

interface Produced {
  ok: boolean;
  title: string | null;
  detail: string;
  row?: Omit<GeneratedItemRow, "status" | "usedInInterviewId" | "createdAt">;
}

async function produce(ctx: GenerationContext, slot: SlotRequest): Promise<Produced> {
  if (!spendGeneration(ctx.userId, slot.kind)) return { ok: false, title: null, detail: "daily generation budget reached" };
  const topic = slot.topic ?? ctx.topic;
  const c: GenerationContext = { ...ctx, difficulty: slot.difficulty, topic };
  const roleId = contextRole(c);
  if (slot.kind === "coding") {
    const { problem, report } = await withCodingSlot(() => generateCodingDetailed(c));
    if (!problem) return { ok: false, title: report.title, detail: report.reason ?? "failed" };
    return {
      ok: true,
      title: problem.title,
      detail: `${problem.tests.length} tests, ${report.repairs} repairs`,
      row: {
        id: problem.id,
        userId: ctx.userId,
        roleId,
        topic: topic ?? null,
        kind: "coding",
        difficulty: problem.difficulty,
        tags: problem.tags,
        category: null,
        title: problem.title,
        data: { kind: "coding", problem },
      },
    };
  }
  if (slot.kind === "mcq") {
    const category = slot.category ?? mcqCategoryFor(c);
    const { mcq, report } = await generateMcqDetailed({ ...c, category });
    if (!mcq) return { ok: false, title: report.title, detail: report.reason ?? "failed" };
    const data: GeneratedPayload = { kind: "mcq", category, title: mcq.title, topics: mcq.topics, tags: mcq.tags, instance: mcq.instance };
    return {
      ok: true,
      title: mcq.title,
      detail: category,
      row: { id: `gen:${nanoid(12)}`, userId: ctx.userId, roleId, topic: topic ?? null, kind: "mcq", difficulty: c.difficulty, tags: mcq.tags, category, title: mcq.title, data },
    };
  }
  const { question, report } = await generateConceptualDetailed(c);
  if (!question) return { ok: false, title: report.title, detail: report.reason ?? "failed" };
  return {
    ok: true,
    title: question.title,
    detail: report.anchor ?? "role",
    row: {
      id: question.id,
      userId: ctx.userId,
      roleId,
      topic: topic ?? null,
      kind: "conceptual",
      difficulty: question.difficulty,
      tags: question.tags,
      category: null,
      title: question.title,
      data: { kind: "conceptual", question },
    },
  };
}

function store(
  row: NonNullable<Produced["row"]>,
  status: "ready" | "used",
  interviewId: string | null,
): GeneratedItemRow | null {
  try {
    db.insert(schema.generatedItems).values({ ...row, status, usedInInterviewId: interviewId }).run();
    return db.select().from(schema.generatedItems).where(eq(schema.generatedItems.id, row.id)).get() ?? null;
  } catch (err) {
    log(`storing generated item failed: ${errorMessage(err)}`);
    return null;
  }
}

// ───────────────────────────── take ─────────────────────────────

/** Ready rows the given interview may take: free, reserved for it, or reserved for an interview no longer active. */
function takeableRows(
  userId: string,
  kind: GeneratedKind,
  lo: Difficulty,
  hi: Difficulty,
  interviewId: string,
  category?: McqCategory,
  roleId?: RoleId,
) {
  const t = schema.generatedItems;
  const iv = schema.interviews;
  const conds = [
    eq(t.userId, userId),
    eq(t.kind, kind),
    eq(t.status, "ready"),
    gte(t.difficulty, lo),
    lte(t.difficulty, hi),
    or(isNull(t.usedInInterviewId), eq(t.usedInInterviewId, interviewId), isNull(iv.id), ne(iv.status, "active")),
  ];
  if (roleId) conds.push(roleCond(roleId));
  if (category) conds.push(eq(t.category, category));
  return db
    .select({ row: t })
    .from(t)
    .leftJoin(iv, eq(t.usedInInterviewId, iv.id))
    .where(and(...conds))
    .all()
    .map((r) => r.row);
}

export interface TakeOptions {
  userId: string;
  kind: GeneratedKind;
  difficulty: Difficulty;
  preferTags: string[];
  category?: McqCategory;
  interviewId: string;
  /** only rows generated for this role (NULL role_id counts as "swe"); omitted = any role */
  roleId?: RoleId;
  /** preferred practice topic id: rows generated for it rank first, then rows sharing its tags */
  topic?: string;
  /** with `topic`: only rows generated for the topic or sharing its tags */
  topicStrict?: boolean;
}

/**
 * Take the best matching "ready" item and mark it used by `interviewId` (race-safe: the UPDATE only
 * succeeds while the row is still ready; on a lost race the next candidate is tried).
 * Ranking: reserved for this interview first, then topic fit, exact difficulty, tag overlap with
 * `preferTags`, recency.
 */
export function takeFromPool(opts: TakeOptions): GeneratedItemRow | null {
  const t = schema.generatedItems;
  const rows = takeableRows(
    opts.userId,
    opts.kind,
    clampDifficulty(opts.difficulty - 1),
    clampDifficulty(opts.difficulty + 1),
    opts.interviewId,
    opts.category,
    opts.roleId,
  );
  if (rows.length === 0) return null;
  const prefer = new Set(opts.preferTags);
  const ranked = rows
    .map((row) => ({
      row,
      mine: row.usedInInterviewId === opts.interviewId ? 0 : 1,
      topic: topicRank(row, opts.topic),
      dist: Math.abs(row.difficulty - opts.difficulty),
      overlap: row.tags.filter((tag) => prefer.has(tag)).length,
    }))
    .filter((r) => !(opts.topicStrict && opts.topic) || r.topic <= 1)
    .sort(
      (a, b) =>
        a.mine - b.mine ||
        a.topic - b.topic ||
        a.dist - b.dist ||
        b.overlap - a.overlap ||
        b.row.createdAt.localeCompare(a.row.createdAt),
    );
  for (const { row } of ranked) {
    const res = db
      .update(t)
      .set({ status: "used", usedInInterviewId: opts.interviewId })
      .where(and(eq(t.id, row.id), eq(t.status, "ready")))
      .run();
    if (res.changes === 1) return { ...row, status: "used", usedInInterviewId: opts.interviewId };
  }
  return null;
}

/**
 * takeFromPool, and if nothing fits yet, wait (up to `timeoutMs`) for generations already in flight for
 * this user + kind (+ role; free-pool or reserved for this interview) to land, then take. Never starts a
 * generation.
 */
export async function awaitPoolItem(opts: TakeOptions & { timeoutMs: number }): Promise<GeneratedItemRow | null> {
  const deadline = Date.now() + opts.timeoutMs;
  for (;;) {
    const row = takeFromPool(opts);
    if (row) return row;
    const pending = [...g.inflight].filter(
      (f) =>
        f.userId === opts.userId &&
        f.kind === opts.kind &&
        (!opts.roleId || f.roleId === opts.roleId) &&
        (!(opts.topicStrict && opts.topic) || f.topic === opts.topic) &&
        (!opts.category || !f.category || f.category === opts.category) &&
        (f.reservedFor === null || f.reservedFor === opts.interviewId),
    );
    const left = deadline - Date.now();
    if (pending.length === 0 || left <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.race(pending.map((p) => p.done.catch(() => undefined))),
      new Promise((resolve) => {
        timer = setTimeout(resolve, left);
      }),
    ]);
    clearTimeout(timer);
  }
}

// ───────────────────────────── generate now (engine slot with a timeout) ─────────────────────────────

/**
 * Generate one item for a slot of `interviewId` right now. Resolves with the stored row (status "used" by
 * that interview — same shape as takeFromPool) or null on failure / timeout. A result that arrives after
 * the timeout is not wasted: it is stored as "ready", reserved for the same interview (a later slot or
 * awaitPoolItem picks it up; once the interview ends it becomes a normal pool item).
 */
export async function generateItem(opts: {
  ctx: GenerationContext;
  kind: GeneratedKind;
  category?: McqCategory;
  interviewId: string;
  /** default: no timeout */
  timeoutMs?: number;
}): Promise<GeneratedItemRow | null> {
  if (!llmEnabled()) return null;
  if (opts.kind === "coding" && !(await sandboxAvailable())) return null;
  const slot: SlotRequest = { kind: opts.kind, difficulty: opts.ctx.difficulty, category: opts.category };
  const work = track(
    {
      userId: opts.ctx.userId,
      kind: opts.kind,
      category: opts.category ?? null,
      roleId: contextRole(opts.ctx),
      topic: opts.ctx.topic ?? null,
      reservedFor: opts.interviewId,
    },
    produce(opts.ctx, slot).catch((err: unknown): Produced => ({ ok: false, title: null, detail: errorMessage(err) })),
  );
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const result = await (opts.timeoutMs
    ? Promise.race([
        work,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            timedOut = true;
            resolve(null);
          }, opts.timeoutMs);
        }),
      ])
    : work);
  clearTimeout(timer);
  if (timedOut || !result) {
    void work.then((late) => {
      if (late.row) store(late.row, "ready", opts.interviewId);
    });
    log(`user ${opts.ctx.userId} ${opts.kind} generation passed its ${opts.timeoutMs} ms budget; result will go to the pool`);
    return null;
  }
  if (!result.row) return null;
  return store(result.row, "used", opts.interviewId);
}

// ───────────────────────────── pre-generate for an interview ─────────────────────────────

/**
 * Fire-and-forget: make sure every planned slot of `interviewId` will have a verified item. Slots that an
 * existing free pool item can serve get that item reserved right away; the rest are generated in parallel
 * (coding: at most 2 at a time process-wide) and stored reserved for the interview. Consume with
 * takeFromPool / awaitPoolItem using the same interviewId.
 */
export async function pregenerateForInterview(opts: {
  userId: string;
  interviewId: string;
  slots: SlotRequest[];
  /** defaults to the user's context from the DB; fields given here override it */
  ctx?: Partial<GenerationContext>;
  /** called once per row reserved for the interview (existing pool item or freshly generated) */
  onReady?: (row: GeneratedItemRow, slot: SlotRequest) => void;
}): Promise<GeneratedItemRow[]> {
  const out: GeneratedItemRow[] = [];
  const ready = (row: GeneratedItemRow | null, slot: SlotRequest) => {
    if (!row) return;
    out.push(row);
    try {
      opts.onReady?.(row, slot);
    } catch (err) {
      log(`pregenerateForInterview onReady failed: ${errorMessage(err)}`);
    }
  };
  try {
    // Synchronous up to the first await: existing items are reserved and every generation is registered as
    // in flight before this returns, so an awaitPoolItem call right after it waits for them.
    if (!llmEnabled() || opts.slots.length === 0) return out;
    const base = contextForUser(opts.userId, undefined, opts.ctx?.roleId);
    if (!base) return out;
    const ctx: GenerationContext = { ...base, ...opts.ctx, userId: opts.userId };
    const roleId = contextRole(ctx);
    const todo: SlotRequest[] = [];
    for (const slot of opts.slots) {
      const existing = reserveExisting(opts.userId, opts.interviewId, slot, roleId, ctx.topic);
      if (existing) ready(existing, slot);
      else todo.push(slot);
    }
    const started = Date.now();
    const works = todo.map((slot) =>
      track(
        {
          userId: opts.userId,
          kind: slot.kind,
          category: slot.category ?? null,
          roleId,
          topic: slot.topic ?? ctx.topic ?? null,
          reservedFor: opts.interviewId,
        },
        (async (): Promise<Produced> => {
          if (slot.kind === "coding" && !(await sandboxAvailable())) return { ok: false, title: null, detail: "sandbox unavailable" };
          return produce(ctx, slot);
        })().catch((err: unknown): Produced => ({ ok: false, title: null, detail: errorMessage(err) })),
      ).then((r) => {
        if (r.row) ready(store(r.row, "ready", opts.interviewId), slot);
        return r;
      }),
    );
    const results = await Promise.all(works);
    const ok = results.filter((r) => r.ok).length;
    log(
      `interview ${opts.interviewId}: pre-generated ${ok}/${todo.length} (${opts.slots.length - todo.length} reserved from the pool) in ${secs(Date.now() - started)}`,
    );
  } catch (err) {
    log(`pregenerateForInterview(${opts.interviewId}) failed: ${errorMessage(err)}`);
  }
  return out;
}

/**
 * Reserve a free ready item of the role matching the slot (a topic slot only takes rows of that topic or
 * sharing its tags; exact topic, then exact difficulty first, then ±1). The reserved row, or null.
 */
function reserveExisting(
  userId: string,
  interviewId: string,
  slot: SlotRequest,
  roleId: RoleId,
  ctxTopic?: string,
): GeneratedItemRow | null {
  const t = schema.generatedItems;
  const topic = slot.topic ?? ctxTopic;
  const conds = [
    eq(t.userId, userId),
    roleCond(roleId),
    eq(t.kind, slot.kind),
    eq(t.status, "ready"),
    isNull(t.usedInInterviewId),
    gte(t.difficulty, clampDifficulty(slot.difficulty - 1)),
    lte(t.difficulty, clampDifficulty(slot.difficulty + 1)),
  ];
  if (slot.category) conds.push(eq(t.category, slot.category));
  const rows = db
    .select()
    .from(t)
    .where(and(...conds))
    .all()
    .filter((r) => topicRank(r, topic) <= 1)
    .sort(
      (a, b) =>
        topicRank(a, topic) - topicRank(b, topic) ||
        Math.abs(a.difficulty - slot.difficulty) - Math.abs(b.difficulty - slot.difficulty),
    );
  for (const row of rows) {
    const res = db
      .update(t)
      .set({ usedInInterviewId: interviewId })
      .where(and(eq(t.id, row.id), eq(t.status, "ready"), isNull(t.usedInInterviewId)))
      .run();
    if (res.changes === 1) return { ...row, usedInInterviewId: interviewId };
  }
  return null;
}

// ───────────────────────────── background top-up ─────────────────────────────

interface WarmOpts {
  kinds?: GeneratedKind[];
  difficulty?: Difficulty;
  /** top up for this role (default: the profile's) */
  roleId?: RoleId;
  /** practice topic ids to spread the slots over (default: the role's general mix) */
  topics?: string[];
  /**
   * Quick top-up: MCQ + conceptual first, then a single coding problem. Default: on when the role is not
   * the profile's or topics are given (a role switch / practice warm-up), off for the profile's own role.
   */
  light?: boolean;
}

export interface WarmSummary {
  userId: string;
  roleId: RoleId;
  difficulty: Difficulty;
  generated: { kind: GeneratedKind; ok: boolean; title: string | null; ms: number; detail: string }[];
  ready: Record<GeneratedKind, number>;
  stoppedBecause: string;
}

const warmKey = (opts?: WarmOpts) => `${opts?.roleId ?? ""}|${(opts?.topics ?? []).join(",")}`;

/**
 * Fire-and-forget pool top-up; never throws, one run per user at a time. Calls made while a run is in
 * flight are queued (the latest per role + topics wins) and run afterwards.
 */
export function warmPool(userId: string, opts?: WarmOpts): void {
  try {
    if (!llmEnabled()) return;
    if (g.running.has(userId)) {
      const q = g.queued.get(userId) ?? new Map<string, WarmOpts | undefined>();
      const key = warmKey(opts);
      q.delete(key);
      q.set(key, opts);
      g.queued.set(userId, q);
      return;
    }
    const run = (async () => {
      try {
        await warmPoolNow(userId, opts);
      } catch (err) {
        log(`user ${userId} warm failed: ${errorMessage(err)}`);
      } finally {
        g.running.delete(userId);
        const q = g.queued.get(userId);
        const next = q?.entries().next().value;
        if (q && next) {
          q.delete(next[0]);
          if (q.size === 0) g.queued.delete(userId);
          warmPool(userId, next[1]);
        }
      }
    })();
    g.running.set(userId, run);
  } catch (err) {
    log(`warmPool(${userId}) could not start: ${errorMessage(err)}`);
  }
}

/** True while a warm run is in flight for the user. */
export function isWarming(userId: string): boolean {
  return g.running.has(userId);
}

function readyRows(userId: string): GeneratedItemRow[] {
  const t = schema.generatedItems;
  return db
    .select()
    .from(t)
    .where(and(eq(t.userId, userId), eq(t.status, "ready")))
    .all();
}

/**
 * The 3 MCQ categories most relevant to the candidate for their role (role preset weights plus the
 * candidate's tags), plus quantitative.
 */
export function mcqCategoriesFor(ctx: GenerationContext): McqCategory[] {
  const tags = new Set(candidateTags(ctx));
  const weights = rolePreset(contextRole(ctx)).mcqCategories;
  const cats = unique([...(Object.keys(weights) as McqCategory[]), ...CS_MCQ_CATEGORIES]).filter((c) => c !== "quantitative");
  const scored = cats
    .map((c) => ({ c, score: (weights[c] ?? 0) + 0.5 * MCQ_CATEGORY_TAGS[c].filter((t) => tags.has(t)).length }))
    .sort((a, b) => b.score - a.score);
  return [...scored.slice(0, 3).map((s) => s.c), "quantitative"];
}

/**
 * What a top-up aims to have ready in the role's free pool. Without topics: conceptual at d-1, d, d+1;
 * one MCQ per relevant category; coding at d-1, d, d+1 (light: one at d). With practice topics: up to 3
 * conceptual and 4 MCQ slots spread over the topics that offer them, and 1 (light) or 2 coding slots.
 */
function warmPlan(ctx: GenerationContext, kinds: GeneratedKind[], topics: PracticeTopic[], light: boolean): SlotRequest[] {
  const d = ctx.difficulty;
  const spread = [d, clampDifficulty(d - 1), clampDifficulty(d + 1)];
  const out: SlotRequest[] = [];
  if (topics.length) {
    const offering = (k: GeneratedKind) => shuffled(topics.filter((t) => t.kinds.includes(k)));
    offering("conceptual")
      .slice(0, 3)
      .forEach((t) => out.push({ kind: "conceptual", difficulty: d, topic: t.id }));
    offering("mcq")
      .filter((t) => t.mcqCategories?.length)
      .slice(0, 4)
      .forEach((t) => out.push({ kind: "mcq", difficulty: d, category: t.mcqCategories![0], topic: t.id }));
    offering("coding")
      .filter((t) => t.codingTopics?.length)
      .slice(0, light ? 1 : 2)
      .forEach((t) => out.push({ kind: "coding", difficulty: d, topic: t.id }));
  } else {
    for (const x of spread) out.push({ kind: "conceptual", difficulty: x });
    for (const c of mcqCategoriesFor(ctx)) out.push({ kind: "mcq", difficulty: d, category: c });
    for (const x of light ? [d] : spread) out.push({ kind: "coding", difficulty: x });
  }
  return out.filter((s) => kinds.includes(s.kind));
}

const slotKey = (s: SlotRequest) => `${s.kind}:${s.category ?? ""}:${s.difficulty}:${s.topic ?? ""}`;

/**
 * Planned slots still missing from the role's FREE pool (reserved rows belong to their interview). A kind
 * with at least 2 more free rows than planned (for the planned topics, if any) counts as stocked.
 */
function missingSlots(userId: string, roleId: RoleId, plan: SlotRequest[]): SlotRequest[] {
  const left = readyRows(userId).filter((r) => r.usedInInterviewId === null && rowRole(r) === roleId);
  const out: SlotRequest[] = [];
  for (const kind of ["conceptual", "mcq", "coding"] as GeneratedKind[]) {
    const want = plan.filter((s) => s.kind === kind);
    if (want.length === 0) continue;
    const topics = new Set(want.map((s) => s.topic).filter((x): x is string => Boolean(x)));
    const have = left.filter((r) => r.kind === kind && (topics.size === 0 || (r.topic !== null && topics.has(r.topic))));
    if (have.length >= want.length + 2) continue;
    for (const s of want) {
      const i = left.findIndex(
        (r) =>
          r.kind === kind &&
          (!s.topic || r.topic === s.topic) &&
          (kind === "mcq" ? r.category === s.category && Math.abs(r.difficulty - s.difficulty) <= 1 : r.difficulty === s.difficulty),
      );
      if (i >= 0) left.splice(i, 1);
      else out.push(s);
    }
  }
  return out;
}

function readyCounts(userId: string, roleId: RoleId): Record<GeneratedKind, number> {
  const rows = readyRows(userId).filter((r) => r.usedInInterviewId === null && rowRole(r) === roleId);
  return {
    coding: rows.filter((r) => r.kind === "coding").length,
    mcq: rows.filter((r) => r.kind === "mcq").length,
    conceptual: rows.filter((r) => r.kind === "conceptual").length,
  };
}

/** Room left under the per-role and per-user caps. */
function roomFor(userId: string, roleId: RoleId): number {
  const rows = readyRows(userId);
  return Math.min(POOL_CAP - rows.filter((r) => rowRole(r) === roleId).length, POOL_CAP_TOTAL - rows.length);
}

/**
 * Awaitable pool top-up (warmPool is the fire-and-forget wrapper) for one role (default: the profile's).
 * Missing slots of the plan (see warmPlan) are generated in parallel (coding: ≤ 2 at a time process-wide);
 * a light top-up generates MCQ + conceptual first, then the coding problem. Failed slots are retried once;
 * at most POOL_CAP ready items per role and POOL_CAP_TOTAL per user.
 */
export async function warmPoolNow(userId: string, opts?: WarmOpts): Promise<WarmSummary | null> {
  if (!llmEnabled()) return null;
  const base = contextForUser(userId, opts?.difficulty, opts?.roleId);
  if (!base) return null;
  const roleId = contextRole(base);
  const topics = (opts?.topics ?? []).map((id) => practiceTopic(id)).filter((t): t is PracticeTopic => t !== null);
  const light = opts?.light ?? (roleId !== profileRole(getProfile(userId)) || topics.length > 0);
  let kinds = opts?.kinds ?? (["conceptual", "mcq", "coding"] as GeneratedKind[]);
  if (kinds.includes("coding") && !(await sandboxAvailable())) kinds = kinds.filter((k) => k !== "coding");
  const plan = warmPlan(base, kinds, topics, light);
  const summary: WarmSummary = {
    userId,
    roleId,
    difficulty: base.difficulty,
    generated: [],
    ready: readyCounts(userId, roleId),
    stoppedBecause: "targets met",
  };
  const failures = new Map<string, number>();
  const started = Date.now();

  const runSlots = async (slots: SlotRequest[]) => {
    const ctx: GenerationContext = { ...base, avoidTitles: seenTitles(userId) };
    await Promise.all(
      slots.map(async (slot) => {
        const t0 = Date.now();
        const r = await track(
          { userId, kind: slot.kind, category: slot.category ?? null, roleId, topic: slot.topic ?? null, reservedFor: null },
          produce(ctx, slot).catch((err: unknown): Produced => ({ ok: false, title: null, detail: errorMessage(err) })),
        );
        const stored = r.row ? store(r.row, "ready", null) : null;
        const ok = r.ok && stored !== null;
        if (!ok) failures.set(slotKey(slot), (failures.get(slotKey(slot)) ?? 0) + 1);
        const ms = Date.now() - t0;
        summary.generated.push({ kind: slot.kind, ok, title: r.title, ms, detail: r.detail });
        log(
          `user ${userId} ${roleId} ${slot.kind}${slot.category ? `/${slot.category}` : ""}${slot.topic ? ` [${slot.topic}]` : ""} d${slot.difficulty} ${ok ? "ok" : "failed"} ${secs(ms)}${r.title ? ` "${r.title}"` : ""}${ok ? "" : ` — ${r.detail.slice(0, 160)}`}`,
        );
      }),
    );
  };

  for (let pass = 0; pass < MAX_SLOT_FAILURES; pass++) {
    const room = roomFor(userId, roleId);
    const slots = missingSlots(userId, roleId, plan)
      .filter((s) => (failures.get(slotKey(s)) ?? 0) < MAX_SLOT_FAILURES)
      .slice(0, Math.max(0, room));
    if (room <= 0) summary.stoppedBecause = `pool cap reached`;
    if (slots.length === 0) break;
    if (light) {
      await runSlots(slots.filter((s) => s.kind !== "coding"));
      await runSlots(slots.filter((s) => s.kind === "coding"));
    } else {
      await runSlots(slots);
    }
  }
  if (missingSlots(userId, roleId, plan).length && summary.stoppedBecause === "targets met") {
    summary.stoppedBecause = "some slots failed twice";
  }
  summary.ready = readyCounts(userId, roleId);
  const ok = summary.generated.filter((x) => x.ok).length;
  log(
    `user ${userId} pool warm (${roleId}${topics.length ? `, ${topics.map((t) => t.id).join(",")}` : ""}${light ? ", light" : ""}) done in ${secs(Date.now() - started)}: ${ok}/${summary.generated.length} generated; free pool coding ${summary.ready.coding}, mcq ${summary.ready.mcq}, conceptual ${summary.ready.conceptual} (${summary.stoppedBecause})`,
  );
  return summary;
}
