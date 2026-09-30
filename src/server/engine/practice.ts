import "server-only";
import path from "node:path";
import fs from "node:fs";
import { and, count, desc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { GeneratedItemRow, Interview, InterviewItem } from "@/server/db/schema";
import { newId } from "@/server/auth";
import { allBankItems, instantiateMcq } from "@/server/bank";
import { generationAvailable } from "@/server/generator";
import { badRequest, conflict } from "@/server/http";
import { llmEnabled } from "@/server/llm";
import { resolveCodingProblem } from "@/server/problems";
import { getOwnedInterview } from "@/server/queries";
import { budgetLeft } from "@/server/ratelimit";
import { matchRolePreset, practiceTopic, rolePreset, topicsFor, type PracticeTopic } from "@/lib/roles";
import {
  PRACTICE_DIFFICULTIES,
  type BankItem,
  type Difficulty,
  type ItemAssist,
  type ItemKind,
  type ItemStatus,
  type McqCategory,
  type Personalization,
  type PracticeDifficulty,
  type PracticeSettings,
  type PracticeStats,
  type PublicItemContent,
  type RevealRequest,
  type RevealedSolution,
  type RoleId,
  type UpdatePracticeSettingsRequest,
} from "@/lib/types";
import { DISCRIMINATION, fisherInformation, itemParams, thetaToDifficulty } from "./irt";
import {
  inflightJobs,
  jobContext,
  obtainGenerated,
  reservedRows,
  startJob,
  takeFromUserPool,
  takeReserved,
  type GenJob,
  type RowFilter,
} from "./generation";
import {
  asDifficulty,
  codingContent,
  conceptualContent,
  fromPoolRow,
  getInterviewRow,
  getItemOr404,
  insertPrepared,
  loadItems,
  prepContextFor,
  type PrepContext,
  type PreparedItem,
} from "./materialize";
import { PracticeSettingsSchema } from "./schemas";
import { rankCandidates, type ScoredCandidate } from "./select";
import { itemTagVector } from "./similarity";
import { patchEngineState, readEngineState, roleOf, type SlotSpec } from "./state";
import { APTITUDE_CATEGORIES, termToTags } from "./vocab";
import { clamp, errorMessage, hash32, round, unitHash, withLock } from "./util";

/**
 * Untimed practice sessions. There is no fixed plan: every `next` appends one slot chosen here
 *   kind  = weighted round-robin over the enabled kinds × the role's itemMix,
 *   topic = rotation over the chosen topics (empty = the role's defaults), ~40% steered to weak topics,
 *   difficulty = the chosen level, or (adaptive) the level where the candidate succeeds ~70% of the time,
 * and serves it fast: reserved → pool → in-flight generation (≤ 8 s) → a ready item of another enabled kind →
 * (generation budget used up: a missed item for review) → the curated bank. A small lookahead keeps the next
 * items generating in the background. Hints / solutions (the "assist") reduce an item's score.
 */

export const PRACTICE_MAX_ITEMS = 150;
/** practice `next` waits at most this long for a generated item before falling back */
export const PRACTICE_WAIT_MS = 8_000;
/** a coding-only session may wait this long for a generated problem before serving a curated one */
export const PRACTICE_CODING_ONLY_WAIT_MS = 60_000;
/** the adaptive level aims for this success rate ("desirable difficulty"), not the 50% that maximizes information */
const TARGET_SUCCESS = 0.7;
/** items generating / ready ahead of the candidate, per kind */
const LOOKAHEAD: Record<ItemKind, number> = { coding: 1, mcq: 2, conceptual: 1 };
const MAX_AHEAD = 4;
const WEAK_TOPIC_SHARE = 0.4;
/** each revealed hint multiplies the item score by this */
export const HINT_DECAY = 0.85;
/** a solution / model answer seen before a correct submit caps the item score here */
export const SOLUTION_CAP = 0.2;
/** item score at which a practice item counts as solved */
export const SOLVED_AT = 0.7;

const KIND_ORDER: ItemKind[] = ["coding", "mcq", "conceptual"];
const KIND_LABEL: Record<ItemKind, string> = { coding: "Coding", mcq: "MCQ", conceptual: "Conceptual" };
const EMPTY_ASSIST: ItemAssist = { hints: [], hintsExhausted: false, solution: null, keyPoints: null };

// ───────────── difficulty ─────────────

export interface Band {
  target: Difficulty;
  lo: Difficulty;
  hi: Difficulty;
}

/** Difficulty at which P(correct | θ) ≈ 70%: b = θ − logit(0.7)/a (coding ≈ θ − 0.56, MCQ ≈ θ − 0.85). */
export function adaptiveDifficulty(kind: ItemKind, theta: number): Difficulty {
  const logit = Math.log(TARGET_SUCCESS / (1 - TARGET_SUCCESS));
  return thetaToDifficulty(theta - logit / DISCRIMINATION[kind]);
}

/** Target difficulty + acceptable band for the chosen level. */
export function practiceBand(kind: ItemKind, level: PracticeDifficulty, theta: number): Band {
  const a = adaptiveDifficulty(kind, theta);
  switch (level) {
    case "easy":
      return { target: clamp(a, 1, 2) as Difficulty, lo: 1, hi: 2 };
    case "medium":
      return { target: 3, lo: 2, hi: 4 };
    case "hard":
      return { target: clamp(a, 4, 5) as Difficulty, lo: 4, hi: 5 };
    case "adaptive":
      return { target: a, lo: Math.max(1, a - 1) as Difficulty, hi: Math.min(5, a + 1) as Difficulty };
  }
}

// ───────────── kinds & topics ─────────────

/** Enabled kinds that the chosen topics can produce (all enabled kinds when none fits, e.g. odd combinations). */
export function activeKinds(settings: PracticeSettings, roleId: RoleId): ItemKind[] {
  const fit = settings.kinds.filter((k) => topicsFor(k, settings.topics, roleId).length > 0);
  return fit.length ? fit : settings.kinds;
}

/** Topics a slot of `kind` may be about: the chosen ones for that kind, else the role's defaults. */
function topicPool(kind: ItemKind, settings: PracticeSettings, roleId: RoleId): PracticeTopic[] {
  const chosen = topicsFor(kind, settings.topics, roleId);
  return chosen.length ? chosen : topicsFor(kind, [], roleId);
}

interface TopicScope {
  topics: PracticeTopic[];
  ids: Set<string>;
  tags: Set<string>;
  categories: Set<McqCategory>;
  /** no explicit topic choice: anything for the role is fine */
  any: boolean;
}

function topicScope(kind: ItemKind, settings: PracticeSettings, roleId: RoleId): TopicScope {
  const topics = topicPool(kind, settings, roleId);
  return {
    topics,
    ids: new Set(topics.map((t) => t.id)),
    tags: new Set(topics.flatMap((t) => t.tags)),
    categories: new Set(topics.flatMap((t) => t.mcqCategories ?? [])),
    any: settings.topics.length === 0,
  };
}

/**
 * Does a generated row fit the topic choice? MCQs must be in one of the topics' categories (so an aptitude
 * question never lands in a CS session); rows generated for a topic must match it; others match by tags.
 */
function rowFitsScope(row: Pick<GeneratedItemRow, "topic" | "tags" | "category" | "kind">, scope: TopicScope): boolean {
  if (row.kind === "mcq" && row.category && scope.categories.size > 0 && !scope.categories.has(row.category as McqCategory)) {
    return false;
  }
  if (scope.any) return true;
  if (row.topic) return scope.ids.has(row.topic);
  return row.tags.some((t) => scope.tags.has(t));
}

/**
 * How well an item fits the topic choice (0 = off-topic; higher = better; the slot's own topic gets a bonus),
 * and which chosen topic it actually covers (for the selection log / per-topic stats). MCQs match on category
 * first, then tags (a "dsa" question about BSTs covers "trees"); other kinds on tags. The item's first-listed
 * topic (e.g. "graphs" for a grid BFS that also uses a queue) breaks ties.
 */
function topicFit(
  tags: Iterable<string>,
  category: McqCategory | null,
  scope: TopicScope,
  topic: PracticeTopic | null,
  primary: string | undefined = undefined,
): { score: number; topic: PracticeTopic | null } {
  const set = new Set(tags);
  const lead = new Set(primary ? termToTags(primary) : []);
  const scoreFor = (t: PracticeTopic): number => {
    const tag = t.tags.some((x) => set.has(x));
    const first = t.tags.some((x) => lead.has(x));
    if (category == null) return tag ? 0.9 + (first ? 0.1 : 0) : 0;
    const cat = (t.mcqCategories ?? []).includes(category);
    return (cat ? 0.6 : 0) + (tag ? 0.3 : 0) + (first ? 0.1 : 0);
  };
  let best: { score: number; topic: PracticeTopic | null } = { score: 0, topic: null };
  for (const t of scope.topics) {
    const base = scoreFor(t);
    if (base <= 0) continue;
    const score = base + (topic && t.id === topic.id ? 0.25 : 0);
    if (score > best.score) best = { score, topic: t };
  }
  if (topic && !scope.ids.has(topic.id)) {
    const base = scoreFor(topic);
    if (base > 0 && base + 0.25 > best.score) best = { score: base + 0.25, topic };
  }
  return best;
}

function rowInBand(row: { difficulty: number }, band: Band): boolean {
  return row.difficulty >= band.lo && row.difficulty <= band.hi;
}

// ───────────── slot rotation (pure) ─────────────

function pickKind(kinds: ItemKind[], counts: Record<ItemKind, number>, mix: Record<ItemKind, number>): ItemKind {
  let best = kinds[0];
  let bestKey = Infinity;
  for (const k of KIND_ORDER) {
    if (!kinds.includes(k)) continue;
    const key = (counts[k] + 1) / Math.max(1, mix[k] ?? 1);
    if (key < bestKey - 1e-9) {
      best = k;
      bestKey = key;
    }
  }
  return best;
}

function pickTopic(
  topics: PracticeTopic[],
  counts: Map<string, number>,
  previous: string | undefined,
  weak: string[],
  steerToWeak: boolean,
): PracticeTopic | null {
  if (topics.length === 0) return null;
  if (steerToWeak) {
    const w = weak.map((id) => topics.find((t) => t.id === id)).find((t): t is PracticeTopic => Boolean(t));
    if (w) return w;
  }
  return [...topics].sort(
    (a, b) =>
      (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0) ||
      Number(a.id === previous) - Number(b.id === previous) ||
      topics.indexOf(a) - topics.indexOf(b),
  )[0];
}

function pickCategory(topic: PracticeTopic | null, roleId: RoleId, counts: Map<string, number>): McqCategory {
  const fromTopic = topic?.mcqCategories ?? [];
  const weights: [McqCategory, number][] = fromTopic.length
    ? fromTopic.map((c) => [c, 1])
    : (Object.entries(rolePreset(roleId).mcqCategories) as [McqCategory, number][]).filter(([, w]) => w > 0);
  if (weights.length === 0) return "dsa";
  return weights.reduce((best, cur) =>
    ((counts.get(cur[0]) ?? 0) + 1) / cur[1] < ((counts.get(best[0]) ?? 0) + 1) / best[1] ? cur : best,
  )[0];
}

/**
 * The next `count` practice slots after `slots` (deterministic; used to append one slot and to predict the
 * lookahead). Rotation counts start at `mixSince` (the last settings change).
 */
export function planPracticeSlots(o: {
  slots: SlotSpec[];
  mixSince: number;
  settings: PracticeSettings;
  roleId: RoleId;
  theta: number;
  seed: number;
  weak: string[];
  count: number;
  excludeKinds?: ItemKind[];
}): SlotSpec[] {
  const all = activeKinds(o.settings, o.roleId);
  const kinds = all.filter((k) => !o.excludeKinds?.includes(k));
  const usable = kinds.length ? kinds : all;
  const mix = rolePreset(o.roleId).itemMix;
  const kindCounts: Record<ItemKind, number> = { coding: 0, mcq: 0, conceptual: 0 };
  const topicCounts = new Map<string, number>();
  const catCounts = new Map<string, number>();
  const since = o.slots.slice(Math.min(o.mixSince, o.slots.length));
  for (const s of since) {
    kindCounts[s.kind]++;
    if (s.topic) topicCounts.set(s.topic, (topicCounts.get(s.topic) ?? 0) + 1);
    if (s.category) catCounts.set(s.category, (catCounts.get(s.category) ?? 0) + 1);
  }
  let previous = o.slots[o.slots.length - 1]?.topic;
  const out: SlotSpec[] = [];
  for (let i = 0; i < o.count; i++) {
    const index = o.slots.length + i;
    const kind = pickKind(usable, kindCounts, mix);
    const topics = topicPool(kind, o.settings, o.roleId);
    const topic = pickTopic(topics, topicCounts, previous, o.weak, unitHash(o.seed, "weak", index) < WEAK_TOPIC_SHARE);
    const category = kind === "mcq" ? pickCategory(topic, o.roleId, catCounts) : undefined;
    const slot: SlotSpec = {
      kind,
      section: "practice",
      difficulty: practiceBand(kind, o.settings.difficulty, o.theta).target,
      ...(topic ? { topic: topic.id } : {}),
      ...(category ? { category } : {}),
    };
    out.push(slot);
    kindCounts[kind]++;
    if (topic) topicCounts.set(topic.id, (topicCounts.get(topic.id) ?? 0) + 1);
    if (category) catCounts.set(category, (catCounts.get(category) ?? 0) + 1);
    previous = topic?.id ?? previous;
  }
  return out;
}

// ───────────── history: starting level, weak topics ─────────────

/** θ at the end of the user's latest session for this role that measured anything (null when none). */
export function latestRoleTheta(userId: string, roleId: RoleId): number | null {
  const rows = db
    .select({
      roleId: schema.interviews.roleId,
      targetRole: schema.interviews.targetRole,
      theta: schema.interviews.theta,
      history: schema.interviews.thetaHistory,
    })
    .from(schema.interviews)
    .where(eq(schema.interviews.userId, userId))
    .orderBy(desc(schema.interviews.startedAt))
    .limit(20)
    .all();
  const hit = rows.find(
    (r) => (r.roleId ?? matchRolePreset(r.targetRole)) === roleId && (r.history?.length ?? 0) > 1 && Number.isFinite(r.theta),
  );
  return hit ? hit.theta : null;
}

/** Per-topic results over the user's recent practice sessions (closed items only). */
export function topicPerformance(userId: string, lastN = 8): Map<string, { attempts: number; mean: number }> {
  const ivs = db
    .select()
    .from(schema.interviews)
    .where(and(eq(schema.interviews.userId, userId), eq(schema.interviews.mode, "practice")))
    .orderBy(desc(schema.interviews.startedAt))
    .limit(lastN)
    .all();
  if (ivs.length === 0) return new Map();
  const topicBySeq = new Map<string, string>();
  for (const iv of ivs) {
    for (const s of readEngineState(iv).selections) if (s.topic) topicBySeq.set(`${iv.id}:${s.seq}`, s.topic);
  }
  const rows = db
    .select({
      interviewId: schema.interviewItems.interviewId,
      seq: schema.interviewItems.seq,
      status: schema.interviewItems.status,
      score: schema.interviewItems.score,
    })
    .from(schema.interviewItems)
    .where(
      inArray(
        schema.interviewItems.interviewId,
        ivs.map((i) => i.id),
      ),
    )
    .all();
  const acc = new Map<string, { attempts: number; sum: number }>();
  for (const r of rows) {
    if (r.status === "active" || r.score == null) continue;
    const topic = topicBySeq.get(`${r.interviewId}:${r.seq}`);
    if (!topic) continue;
    const a = acc.get(topic) ?? { attempts: 0, sum: 0 };
    a.attempts++;
    a.sum += r.score;
    acc.set(topic, a);
  }
  return new Map([...acc].map(([t, a]) => [t, { attempts: a.attempts, mean: a.sum / a.attempts }]));
}

/** Topics with ≥ 2 attempts and < 60% mean score, weakest first. */
export function weakTopicIds(userId: string): string[] {
  return [...topicPerformance(userId)]
    .filter(([, p]) => p.attempts >= 2 && p.mean < 0.6)
    .sort((a, b) => a[1].mean - b[1].mean)
    .map(([t]) => t);
}

// ───────────── stats / scoring ─────────────

function isSolved(item: Pick<InterviewItem, "evaluation" | "score">): boolean {
  return item.evaluation != null && (item.score ?? 0) >= SOLVED_AT;
}

interface StatRow {
  seq: number;
  status: ItemStatus;
  score: number | null;
  /** has an evaluation (answered at least once) */
  answered: boolean;
}

function statsOf(rows: StatRow[]): PracticeStats {
  let attempted = 0;
  let solved = 0;
  let streak = 0;
  let bestStreak = 0;
  for (const it of [...rows].sort((a, b) => a.seq - b.seq)) {
    const ok = it.answered && (it.score ?? 0) >= SOLVED_AT;
    if (it.answered) attempted++;
    if (ok) {
      solved++;
      streak++;
      bestStreak = Math.max(bestStreak, streak);
    } else if (it.status !== "active") {
      streak = 0;
    }
  }
  return { attempted, solved, streak, bestStreak };
}

/** attempted = answered at least once; solved = item score ≥ 0.7 (a solution seen first caps it at 0.2). */
export function practiceStatsOf(items: InterviewItem[]): PracticeStats {
  return statsOf(items.map((i) => ({ seq: i.seq, status: i.status, score: i.score ?? null, answered: i.evaluation != null })));
}

/** Practice stats for several interviews at once (dashboard / list), without loading evaluations. */
export function practiceStatsFor(interviewIds: string[]): Map<string, PracticeStats> {
  if (interviewIds.length === 0) return new Map();
  const rows = db
    .select({
      interviewId: schema.interviewItems.interviewId,
      seq: schema.interviewItems.seq,
      status: schema.interviewItems.status,
      score: schema.interviewItems.score,
      answered: sql<number>`(${schema.interviewItems.evaluation} is not null)`,
    })
    .from(schema.interviewItems)
    .where(inArray(schema.interviewItems.interviewId, interviewIds))
    .all();
  const by = new Map<string, StatRow[]>();
  for (const r of rows) {
    const list = by.get(r.interviewId) ?? [];
    list.push({ seq: r.seq, status: r.status, score: r.score ?? null, answered: Boolean(r.answered) });
    by.set(r.interviewId, list);
  }
  return new Map(interviewIds.map((id) => [id, statsOf(by.get(id) ?? [])]));
}

/** Item score after help: × 0.85 per hint; capped at 0.2 when the solution / model answer was already shown. */
export function practiceScore(raw: number, assist: ItemAssist | null | undefined): number {
  let s = raw * HINT_DECAY ** (assist?.hints.length ?? 0);
  if (assist?.solution || assist?.keyPoints) s = Math.min(s, SOLUTION_CAP);
  return round(clamp(s, 0, 1), 4);
}

export interface PracticeSuggestion {
  direction: "up" | "down";
  to: PracticeDifficulty;
  message: string;
}

const STEP_UP: Partial<Record<PracticeDifficulty, PracticeDifficulty>> = { easy: "medium", medium: "hard" };
const STEP_DOWN: Partial<Record<PracticeDifficulty, PracticeDifficulty>> = { hard: "medium", medium: "easy" };
const BAND_TOP: Record<PracticeDifficulty, number> = { easy: 2, medium: 3, hard: 5, adaptive: 5 };

/**
 * For fixed levels: 3 solved in a row at the top of the band → suggest stepping up; 3 misses in a row →
 * suggest stepping down (for the interviewer to offer; nothing changes automatically). Null otherwise.
 */
export function practiceSuggestion(interview: Interview, items: InterviewItem[]): PracticeSuggestion | null {
  const settings = interview.settings;
  if (interview.mode !== "practice" || !settings || settings.difficulty === "adaptive") return null;
  const since = readEngineState(interview).practice?.mixSince ?? 0;
  const closed = items
    .filter((i) => i.seq > since && (i.status !== "active" || i.evaluation != null))
    .sort((a, b) => a.seq - b.seq)
    .slice(-3);
  if (closed.length < 3) return null;
  const up = STEP_UP[settings.difficulty];
  if (up && closed.every((i) => isSolved(i) && i.difficulty >= BAND_TOP[settings.difficulty])) {
    return { direction: "up", to: up, message: `Three solved in a row — ready to try ${PRACTICE_DIFFICULTIES[up].label}?` };
  }
  const down = STEP_DOWN[settings.difficulty];
  if (down && closed.every((i) => !isSolved(i))) {
    return { direction: "down", to: down, message: `These have been tough — want to switch to ${PRACTICE_DIFFICULTIES[down].label} for a bit?` };
  }
  return null;
}

// ───────────── serving ─────────────

interface Served {
  prepared: PreparedItem;
  slot: SlotSpec;
}

function settingsOf(interview: Interview): PracticeSettings {
  if (!interview.settings) throw new Error(`practice interview ${interview.id} has no settings`);
  return interview.settings;
}

function generationExhausted(userId: string, kind: ItemKind): boolean {
  return budgetLeft(kind === "coding" ? "genCoding" : "genOther", userId) <= 0;
}

/** Free pool rows of this kind for the role (ready, not reserved) — a cheap peek, nothing is taken. */
function peekPool(userId: string, roleId: RoleId, kind: ItemKind): GeneratedItemRow[] {
  return db
    .select()
    .from(schema.generatedItems)
    .where(
      and(
        eq(schema.generatedItems.userId, userId),
        eq(schema.generatedItems.kind, kind),
        eq(schema.generatedItems.status, "ready"),
        isNull(schema.generatedItems.usedInInterviewId),
      ),
    )
    .all()
    .filter((r) => (r.roleId ?? "swe") === roleId);
}

/** Put pool rows this interview took but can't use back into the user's free pool. */
function releaseRows(interviewId: string, ids: string[]): void {
  if (ids.length === 0) return;
  db.update(schema.generatedItems)
    .set({ status: "ready", usedInInterviewId: null })
    .where(
      and(
        inArray(schema.generatedItems.id, ids),
        eq(schema.generatedItems.status, "used"),
        eq(schema.generatedItems.usedInInterviewId, interviewId),
      ),
    )
    .run();
}

/**
 * The user's pool (role-filtered, topic-preferred), held to the practice band and topic choice. MCQs of any
 * category the chosen topics allow are fine (the scope check decides), so the category isn't pinned.
 */
function takePoolPractice(ctx: PrepContext, slot: SlotSpec, band: Band, scope: TopicScope): GeneratedItemRow | null {
  const rejected: string[] = [];
  let target = band.target;
  let found: GeneratedItemRow | null = null;
  const loose: SlotSpec = { ...slot, category: undefined };
  for (let attempt = 0; attempt < 3 && !found; attempt++) {
    const row = takeFromUserPool(ctx.interview, ctx.cp, loose, target);
    if (!row) break;
    if (rowInBand(row, band) && rowFitsScope(row, scope) && !ctx.usedIds.has(row.id)) {
      found = row;
      break;
    }
    rejected.push(row.id); // stays "used" during the loop so the next take can't return it again
    if (!rowInBand(row, band)) target = row.difficulty > band.hi ? band.lo : band.hi;
  }
  releaseRows(ctx.interview.id, rejected);
  return found;
}

function topicReason(p: Personalization | null, topic: PracticeTopic | null): Personalization | null {
  if (!topic) return p;
  const generic = !p || /^Generated (?:for you|fresh)/.test(p.reason);
  if (!generic) return p;
  return { reason: `Fresh ${topic.label.toLowerCase()} question at your level.`, matchedTags: p?.matchedTags ?? [], reframed: false, generated: true };
}

function withTopic(p: PreparedItem, slot: SlotSpec): PreparedItem {
  return { ...p, log: { ...p.log, topic: slot.topic ?? null } };
}

/** Reserved → pool → (optionally) wait for / start generation until `deadline`. */
async function fromGenerated(ctx: PrepContext, slot: SlotSpec, deadline: number | null): Promise<Served | null> {
  const settings = settingsOf(ctx.interview);
  const roleId = roleOf(ctx.interview);
  const band = practiceBand(slot.kind, settings.difficulty, ctx.theta);
  const scope = topicScope(slot.kind, settings, roleId);
  const topic = slot.topic ? practiceTopic(slot.topic) : null;
  const filter: RowFilter = {
    lo: band.lo,
    hi: band.hi,
    accept: (r) => rowFitsScope(r, scope),
    preferTopic: slot.topic,
    anyCategory: true,
  };
  const wrap = (row: GeneratedItemRow | null, source: "reserved" | "pool" | "generated"): Served | null => {
    if (!row) return null;
    const p = fromPoolRow(ctx, row, slot, band.target, source);
    if (!p) return null;
    // log what was actually served: the row's own topic (or the chosen topic its tags cover) and category
    const actualTopic =
      row.topic && scope.ids.has(row.topic)
        ? row.topic
        : (topicFit(row.tags, row.kind === "mcq" ? (row.category as McqCategory | null) : null, scope, topic).topic?.id ?? slot.topic);
    const actual: SlotSpec = {
      ...slot,
      ...(actualTopic ? { topic: actualTopic } : {}),
      ...(row.kind === "mcq" && row.category ? { category: row.category as McqCategory } : {}),
    };
    const t = actual.topic ? practiceTopic(actual.topic) : topic;
    return { prepared: withTopic({ ...p, personalization: topicReason(p.personalization, t) }, actual), slot: actual };
  };

  const reserved = wrap(takeReserved(ctx.interview.id, slot, band.target, ctx.usedIds, filter), "reserved");
  if (reserved) return reserved;
  const pooled = wrap(takePoolPractice(ctx, slot, band, scope), "pool");
  if (pooled) return pooled;
  if (deadline === null || !llmEnabled() || generationExhausted(ctx.userId, slot.kind)) return null;
  const left = deadline - Date.now();
  if (left <= 0 || !(await generationAvailable(slot.kind))) return null;
  const row = await obtainGenerated({
    interview: ctx.interview,
    base: jobContext(ctx.interview, ctx.profile, ctx.cp),
    slot,
    target: band.target,
    usedIds: ctx.usedIds,
    budgetMs: Math.max(0, deadline - Date.now()),
    filter,
    acceptJob: (j) => j.difficulty >= band.lo && j.difficulty <= band.hi && (scope.any || !j.topic || scope.ids.has(j.topic)),
  });
  // a background pool top-up may have landed meanwhile
  return wrap(row, "generated") ?? wrap(takePoolPractice(ctx, slot, band, scope), "pool");
}

/** A slot of another kind, as the rotation would pick its topic / category. */
function slotForKind(ctx: PrepContext, kind: ItemKind): SlotSpec {
  const settings = settingsOf(ctx.interview);
  const roleId = roleOf(ctx.interview);
  const state = ctx.state;
  const [slot] = planPracticeSlots({
    slots: state.slots,
    mixSince: state.practice?.mixSince ?? 0,
    settings: { ...settings, kinds: [kind] },
    roleId,
    theta: ctx.theta,
    seed: state.seed,
    weak: [],
    count: 1,
  });
  return slot;
}

/**
 * An item the candidate missed before (same role), served again when fresh generation is out of budget. Never a
 * behavioral story or a question built from their resume — those belong to their own modes, not to practice.
 */
function reviewMissed(ctx: PrepContext, slot: SlotSpec): Served | null {
  const settings = settingsOf(ctx.interview);
  const roleId = roleOf(ctx.interview);
  const band = practiceBand(slot.kind, settings.difficulty, ctx.theta);
  const scope = topicScope(slot.kind, settings, roleId);
  const topic = slot.topic ? practiceTopic(slot.topic) : null;
  const rows = db
    .select({ item: schema.interviewItems, roleId: schema.interviews.roleId, targetRole: schema.interviews.targetRole })
    .from(schema.interviewItems)
    .innerJoin(schema.interviews, eq(schema.interviewItems.interviewId, schema.interviews.id))
    .where(
      and(
        eq(schema.interviews.userId, ctx.userId),
        eq(schema.interviewItems.kind, slot.kind),
        ne(schema.interviewItems.status, "active"),
        notInArray(schema.interviews.mode, ["behavioral", "resume"]),
      ),
    )
    .orderBy(desc(schema.interviewItems.startedAt))
    .limit(300)
    .all();
  const solvedSince = new Set<string>();
  let pick: { item: InterviewItem; score: number; topic: PracticeTopic | null } | null = null;
  // newest first: a later solve of the same question takes it off the review list
  for (const r of rows) {
    const it = r.item;
    if ((it.score ?? 0) >= SOLVED_AT) {
      solvedSince.add(it.bankId);
      continue;
    }
    if (solvedSince.has(it.bankId) || ctx.usedIds.has(it.bankId) || it.bankId.startsWith("beh:")) continue;
    if ((r.roleId ?? matchRolePreset(r.targetRole)) !== roleId) continue;
    if (it.difficulty < band.lo - 1 || it.difficulty > band.hi + 1) continue;
    const c = it.content;
    const tags = [...itemTagVector({ tags: [], topics: c.topics, category: c.kind === "mcq" ? c.category : undefined }).keys()];
    const fit = topicFit(tags, c.kind === "mcq" ? c.category : null, scope, topic, c.topics[0]);
    if (!scope.any && fit.score === 0) continue;
    const score = fit.score + (rowInBand(it, band) ? 0.5 : 0) - Math.abs(it.difficulty - band.target) * 0.1;
    if (!pick || score > pick.score) pick = { item: it, score, topic: fit.topic };
  }
  if (!pick) return null;
  const it = pick.item;
  const served: SlotSpec = { ...slot, ...(pick.topic ? { topic: pick.topic.id } : {}) };
  const difficulty = asDifficulty(it.difficulty);
  const { a, b } = itemParams(it.kind, difficulty);
  return {
    slot: served,
    prepared: {
      bankId: it.bankId,
      kind: it.kind,
      difficulty,
      instance: it.instance,
      content: it.content,
      personalization: {
        reason: "A second look at one you missed earlier.",
        matchedTags: [],
        reframed: false,
        ...(it.personalization?.generated ? { generated: true } : {}),
      },
      anchor: null,
      log: {
        source: "review",
        theta: ctx.theta,
        targetDifficulty: band.target,
        difficulty,
        info: round(fisherInformation(ctx.theta, a, b) / ((a * a) / 4)),
        similarity: null,
        score: round(pick.score),
        matchedTags: [],
        topic: served.topic ?? null,
      },
    },
  };
}

/** Curated bank by kind / band / topic (no LLM rewrites: practice serves questions as written). */
function bankPractice(ctx: PrepContext, slot: SlotSpec, requireTopic: boolean): Served | null {
  const settings = settingsOf(ctx.interview);
  const roleId = roleOf(ctx.interview);
  const band = practiceBand(slot.kind, settings.difficulty, ctx.theta);
  const scope = topicScope(slot.kind, settings, roleId);
  const topic = slot.topic ? practiceTopic(slot.topic) : null;
  let items = allBankItems().filter((b) => b.kind === slot.kind && !ctx.usedIds.has(b.id));
  if (slot.kind === "mcq") {
    // aptitude MCQs only when an aptitude topic was chosen
    const aptitudeOk = [...scope.categories].some((c) => APTITUDE_CATEGORIES.includes(c));
    items = items.filter((q) => q.kind === "mcq" && (aptitudeOk || !APTITUDE_CATEGORIES.includes(q.category)));
  }
  if (items.length === 0) return null;
  const ranked = rankCandidates({
    kind: slot.kind,
    section: "practice",
    // information peaks where θ = b, so rank around the target difficulty
    theta: (band.target - 3) * 0.9,
    cp: ctx.cp,
    idx: ctx.idx,
    usedIds: ctx.usedIds,
    recentIds: new Set(ctx.state.recentBankIds),
    seed: ctx.state.seed,
    items,
  });
  // in band + on topic first, then in band (role mix / relaxed pass), then the nearest difficulty on topic
  const tier = (x: { fit: number; inBand: boolean }) => (x.inBand ? (x.fit > 0 ? 0 : 1) : 2);
  const scored = ranked
    .map((c) => {
      const vec = ctx.idx.vectors.get(c.item.id);
      const fit = topicFit(
        vec ? vec.keys() : c.item.tags,
        c.item.kind === "mcq" ? c.item.category : null,
        scope,
        topic,
        c.item.topics[0],
      );
      const distance = Math.abs(c.item.difficulty - band.target);
      const value = 0.25 * (1 - distance / 4) + 0.15 * c.similarity + 0.1 * c.jitter - (c.recent ? 0.25 : 0);
      return { c, fit: fit.score, covers: fit.topic, inBand: rowInBand(c.item, band), distance, value };
    })
    .filter((x) => !requireTopic || scope.any || x.fit > 0)
    .sort((x, y) => tier(x) - tier(y) || y.fit - x.fit || x.distance - y.distance || y.value - x.value);
  const best = scored[0];
  if (!best) return null;
  const served: SlotSpec = { ...slot, ...(best.covers ? { topic: best.covers.id } : {}) };
  return { slot: served, prepared: bankPrepared(ctx, best.c, served, band, best.covers ?? topic) };
}

function bankPrepared(ctx: PrepContext, c: ScoredCandidate, slot: SlotSpec, band: Band, topic: PracticeTopic | null): PreparedItem {
  const item: BankItem = c.item;
  const log: PreparedItem["log"] = {
    source: "bank",
    theta: ctx.theta,
    targetDifficulty: band.target,
    difficulty: item.difficulty,
    info: round(c.normInfo),
    similarity: round(c.similarity),
    score: round(c.score),
    matchedTags: c.matched.slice(0, 4),
    topic: slot.topic ?? null,
  };
  const personalization: Personalization | null = topic
    ? { reason: `Picked for your ${topic.label.toLowerCase()} practice.`, matchedTags: c.matched.slice(0, 4), reframed: false }
    : null;
  const base = { difficulty: item.difficulty, personalization, anchor: null, log };
  switch (item.kind) {
    case "coding":
      void item.tests.length; // bank tests are built lazily — pay that now, not on the first run
      return { ...base, bankId: item.id, kind: "coding", instance: { kind: "coding", bankId: item.id }, content: codingContent(item, item.statement) };
    case "mcq": {
      const seed = hash32(`${ctx.state.seed}:${item.id}`) & 0x7fffffff;
      const inst = instantiateMcq(item, seed);
      const content: PublicItemContent = {
        kind: "mcq",
        title: item.title,
        category: item.category,
        prompt: inst.prompt,
        options: inst.options,
        topics: item.topics,
      };
      return { ...base, bankId: item.id, kind: "mcq", instance: { kind: "mcq", bankId: item.id, seed, ...inst }, content };
    }
    case "conceptual":
      return {
        ...base,
        bankId: item.id,
        kind: "conceptual",
        instance: { kind: "conceptual", bankId: item.id, prompt: item.prompt, rubric: item.rubric, followUps: item.followUps },
        content: conceptualContent(item, item.prompt),
      };
  }
}

/**
 * Fill one practice slot: reserved → pool → in-flight / new generation (until `deadline`) → a ready generated
 * item of another enabled kind → (generation budget used up) a missed item to review → the curated bank
 * (on-topic first, the slot's kind first) → anything left.
 */
async function servePractice(ctx: PrepContext, slot: SlotSpec, deadline: number): Promise<Served | null> {
  const settings = settingsOf(ctx.interview);
  const roleId = roleOf(ctx.interview);
  const others = activeKinds(settings, roleId).filter((k) => k !== slot.kind);

  const generated = await fromGenerated(ctx, slot, deadline);
  if (generated) return generated;
  for (const k of others) {
    const alt = await fromGenerated(ctx, slotForKind(ctx, k), null);
    if (alt) return alt;
  }
  const slots = [slot, ...others.map((k) => slotForKind(ctx, k))];
  for (const s of slots) {
    if (llmEnabled() && generationExhausted(ctx.userId, s.kind)) {
      const review = reviewMissed(ctx, s);
      if (review) return review;
    }
  }
  for (const requireTopic of [true, false]) {
    for (const s of slots) {
      const bank = bankPractice(ctx, s, requireTopic);
      if (bank) return bank;
    }
  }
  for (const s of slots) {
    const review = reviewMissed(ctx, s);
    if (review) return review;
  }
  return null;
}

/**
 * Append and materialize the next practice item. The first item of a mixed session opens with a quick kind
 * unless a generated coding problem is already waiting (the first coding problem generates meanwhile).
 * Returns null when nothing can be served (cap reached or every source exhausted).
 */
export async function materializePractice(ctx: PrepContext, opts: { first?: boolean } = {}): Promise<InterviewItem | null> {
  const settings = settingsOf(ctx.interview);
  const roleId = roleOf(ctx.interview);
  const items = loadItems(ctx.interview.id);
  if (items.length >= PRACTICE_MAX_ITEMS) return null;
  ctx.usedIds = new Set(items.map((i) => i.bankId));
  ctx.askedPrompts = items.map((i) => (i.content.kind === "coding" ? i.content.statement : i.content.prompt));
  const kinds = activeKinds(settings, roleId);
  let exclude: ItemKind[] = [];
  if (opts.first && llmEnabled() && kinds.includes("coding") && kinds.length > 1) {
    const band = practiceBand("coding", settings.difficulty, ctx.theta);
    const scope = topicScope("coding", settings, roleId);
    const ready = peekPool(ctx.userId, roleId, "coding").some((r) => rowInBand(r, band) && rowFitsScope(r, scope));
    if (!ready) exclude = ["coding"];
  }
  const [slot] = planPracticeSlots({
    slots: ctx.state.slots,
    mixSince: ctx.state.practice?.mixSince ?? 0,
    settings,
    roleId,
    theta: ctx.theta,
    seed: ctx.state.seed,
    weak: weakTopicIds(ctx.userId),
    count: 1,
    excludeKinds: exclude,
  });
  if (exclude.includes("coding") && !generationExhausted(ctx.userId, "coding") && (await generationAvailable("coding"))) {
    // opening with a quick question: the first coding problem starts generating right now
    const c = slotForKind(ctx, "coding");
    void startJob(ctx.interview, jobContext(ctx.interview, ctx.profile, ctx.cp), {
      kind: "coding",
      difficulty: c.difficulty ?? practiceBand("coding", settings.difficulty, ctx.theta).target,
      ...(c.topic ? { topic: c.topic } : {}),
    });
  }
  const codingOnly = kinds.length === 1 && kinds[0] === "coding";
  const deadline = Date.now() + (codingOnly ? PRACTICE_CODING_ONLY_WAIT_MS : PRACTICE_WAIT_MS);
  const served = await servePractice(ctx, slot, deadline);
  if (!served) return null;
  const final: SlotSpec = {
    ...served.slot,
    kind: served.prepared.kind,
    difficulty: served.slot.difficulty ?? served.prepared.difficulty,
  };
  return insertPrepared(ctx.interview.id, items.length + 1, served.prepared, final);
}

// ───────────── lookahead prefetch ─────────────

/**
 * Keep a small lookahead generating for this session (1 coding, ≤ 2 MCQ, 1 conceptual; ≤ 4 in total) at the
 * predicted next targets. Ready reserved / free-pool items that fit already count. Fire-and-forget.
 */
export function prefetchPractice(interviewId: string): void {
  void (async () => {
    try {
      if (!llmEnabled()) return;
      const interview = getInterviewRow(interviewId);
      if (interview.mode !== "practice" || interview.status !== "active" || !interview.settings) return;
      const settings = interview.settings;
      const roleId = roleOf(interview);
      const state = readEngineState(interview);
      if (state.slots.length >= PRACTICE_MAX_ITEMS) return;
      const kinds = activeKinds(settings, roleId);
      const plan = planPracticeSlots({
        slots: state.slots,
        mixSince: state.practice?.mixSince ?? 0,
        settings,
        roleId,
        theta: interview.theta,
        seed: state.seed,
        weak: weakTopicIds(interview.userId),
        count: 6,
      });
      const available = new Map<ItemKind, boolean>();
      for (const kind of kinds) available.set(kind, await generationAvailable(kind));
      // no awaits from here on: counting and starting jobs must not interleave with another prefetch
      const reserved = reservedRows(interview.id);
      const jobs = inflightJobs(interview.id);
      const fits = (row: GeneratedItemRow, kind: ItemKind) =>
        row.kind === kind &&
        rowInBand(row, practiceBand(kind, settings.difficulty, interview.theta)) &&
        rowFitsScope(row, topicScope(kind, settings, roleId));
      let ahead = reserved.filter((r) => kinds.some((k) => fits(r, k))).length + jobs.length;
      const ctx = prepContextFor(interview);
      const base = jobContext(interview, ctx.profile, ctx.cp);
      for (const kind of KIND_ORDER) {
        if (!kinds.includes(kind) || !available.get(kind) || generationExhausted(interview.userId, kind)) continue;
        const have =
          reserved.filter((r) => fits(r, kind)).length +
          jobs.filter((j) => j.kind === kind).length +
          peekPool(interview.userId, roleId, kind).filter((r) => fits(r, kind)).length;
        const need = LOOKAHEAD[kind] - have;
        if (need <= 0) continue;
        const targets = plan.filter((s) => s.kind === kind);
        const fallback = slotForKind(ctx, kind);
        for (let i = 0; i < need && ahead < MAX_AHEAD; i++) {
          const s = targets[i] ?? targets[targets.length - 1] ?? fallback;
          const job: GenJob = {
            kind,
            difficulty: s.difficulty ?? practiceBand(kind, settings.difficulty, interview.theta).target,
            ...(s.category ? { category: s.category } : {}),
            ...(s.topic ? { topic: s.topic } : {}),
          };
          void startJob(interview, base, job);
          ahead++;
        }
      }
    } catch (err) {
      console.warn(`[engine] practice prefetch for ${interviewId} failed: ${errorMessage(err)}`);
    }
  })();
}

// ───────────── settings ─────────────

function settingsLine(s: PracticeSettings): string {
  const kinds = KIND_ORDER.filter((k) => s.kinds.includes(k)).map((k) => KIND_LABEL[k]);
  const topics = s.topics.map((t) => practiceTopic(t)?.label ?? t);
  return `Settings: ${PRACTICE_DIFFICULTIES[s.difficulty].label} · ${kinds.join(", ")} · ${topics.length ? topics.join(", ") : "Mixed topics"}`;
}

function sameSettings(a: PracticeSettings, b: PracticeSettings): boolean {
  const eqSet = (x: string[], y: string[]) => x.length === y.length && x.every((v) => y.includes(v));
  return a.difficulty === b.difficulty && eqSet(a.kinds, b.kinds) && eqSet(a.topics, b.topics);
}

/**
 * PATCH /settings: merge + validate, store, restart the kind/topic rotation, hand reservations that no longer
 * fit back to the pool, note it in the transcript and start generating for the new target. Applies from the
 * next question.
 */
export function updatePracticeSettings(userId: string, interviewId: string, patch: UpdatePracticeSettingsRequest): PracticeSettings {
  const interview = getOwnedInterview(userId, interviewId);
  if (interview.mode !== "practice" || !interview.settings) throw badRequest("Only practice sessions have settings");
  if (interview.status !== "active") throw conflict("This session has already ended");
  const merged: PracticeSettings = PracticeSettingsSchema.parse({ ...interview.settings, ...patch });
  if (sameSettings(merged, interview.settings)) return merged;

  db.update(schema.interviews).set({ settings: merged }).where(eq(schema.interviews.id, interviewId)).run();
  const roleId = roleOf(interview);
  const kinds = activeKinds(merged, roleId);
  const stale = reservedRows(interviewId)
    .filter((r) => {
      const kind = r.kind as ItemKind;
      if (!kinds.includes(kind)) return true;
      return !rowInBand(r, practiceBand(kind, merged.difficulty, interview.theta)) || !rowFitsScope(r, topicScope(kind, merged, roleId));
    })
    .map((r) => r.id);
  if (stale.length) {
    db.update(schema.generatedItems)
      .set({ usedInInterviewId: null })
      .where(
        and(
          inArray(schema.generatedItems.id, stale),
          eq(schema.generatedItems.status, "ready"),
          eq(schema.generatedItems.usedInInterviewId, interviewId),
        ),
      )
      .run();
  }
  const staleSet = new Set(stale);
  patchEngineState(interviewId, (s) => ({
    ...s,
    reserved: s.reserved.filter((id) => !staleSet.has(id)),
    practice: { ...(s.practice ?? { mixSince: 0 }), mixSince: s.slots.length },
  }));
  const active = loadItems(interviewId).find((i) => i.status === "active");
  db.insert(schema.transcriptTurns)
    .values({
      id: newId("turn_"),
      interviewId,
      itemId: active?.id ?? null,
      role: "system",
      text: settingsLine(merged),
      trigger: "settings_changed",
    })
    .run();
  prefetchPractice(interviewId);
  return merged;
}

// ───────────── hints & solutions ─────────────

function approachHint(optimal: { time: string; space: string; approach: string }): string {
  const approach = optimal.approach.trim().replace(/\s+/g, " ");
  const mentionsTime = optimal.time && approach.includes(optimal.time);
  return mentionsTime || !optimal.time ? approach : `${approach.replace(/\.?$/, ".")} Aim for ${optimal.time} time.`;
}

function hintLadder(item: InterviewItem): string[] {
  const inst = item.instance;
  if (inst.kind === "coding") {
    const problem = resolveCodingProblem(inst);
    if (!problem) return [];
    return [...problem.hints.map((h) => h.trim()).filter(Boolean), approachHint(problem.optimal)];
  }
  if (inst.kind === "conceptual") return inst.rubric.map((r) => r.trim()).filter(Boolean);
  // MCQ: one nudge that rules out a wrong option (never more — two eliminations would make it a coin flip)
  const wrong = inst.options.map((_, i) => i).filter((i) => i !== inst.answerIndex);
  if (wrong.length < 2) return [];
  const i = wrong[hash32(`${item.id}:nudge`) % wrong.length];
  const letter = String.fromCharCode(65 + i);
  return [`It's not ${letter} (${inst.options[i].trim()}).`];
}

function failedAttempts(interviewId: string, itemId: string): { submits: number; failed: number } {
  const runs = db
    .select({ kind: schema.codeRuns.kind, result: schema.codeRuns.result })
    .from(schema.codeRuns)
    .where(and(eq(schema.codeRuns.interviewId, interviewId), eq(schema.codeRuns.itemId, itemId)))
    .all();
  return {
    submits: runs.filter((r) => r.kind === "submit").length,
    failed: runs.filter((r) => r.result.status !== "ok" || r.result.passed < r.result.total).length,
  };
}

const BANK_SOLUTIONS_DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), "scripts", "bank", "solutions");

/** Python reference for a curated bank problem ("" when this deployment doesn't ship one). */
function bankReferencePython(bankId: string): string {
  if (!/^[a-z0-9-]+$/.test(bankId)) return "";
  try {
    return fs.readFileSync(path.join(/*turbopackIgnore: true*/ BANK_SOLUTIONS_DIR, `${bankId}.py`), "utf8").trim();
  } catch {
    return "";
  }
}

function codingSolution(item: InterviewItem): RevealedSolution {
  const inst = item.instance;
  if (inst.kind !== "coding") throw badRequest("Not a coding question");
  const problem = resolveCodingProblem(inst);
  if (!problem) throw conflict("This coding problem is no longer available");
  const code = inst.problem ? inst.problem.referencePython.trim() : bankReferencePython(inst.bankId);
  return {
    approach: problem.optimal.approach.trim(),
    time: problem.optimal.time,
    space: problem.optimal.space,
    code,
    language: "python",
  };
}

/**
 * POST /reveal (practice only, active item only). "hint" → the next rung of the item's hint ladder (coding:
 * the problem's hints, then the optimal approach; conceptual: one rubric point at a time; MCQ: one nudge that
 * rules out a wrong option). "solution" → coding: the reference approach, complexity and Python code (after a
 * submit, 2 failed runs/submits or a hint); conceptual: the rubric as model-answer key points; MCQ: 400 —
 * the explanation comes with the answer.
 */
export async function revealAssist(userId: string, interviewId: string, req: RevealRequest): Promise<ItemAssist> {
  return withLock(interviewId, async () => {
    const interview = getOwnedInterview(userId, interviewId);
    if (interview.mode !== "practice") throw badRequest("Hints and solutions are only available in practice sessions");
    if (interview.status !== "active") throw conflict("This session has already ended");
    const item = getItemOr404(interviewId, req.itemId);
    if (item.status !== "active") throw conflict("This question is no longer active");
    const cur: ItemAssist = { ...EMPTY_ASSIST, ...(item.assist ?? {}) };
    let next: ItemAssist;
    if (req.what === "hint") {
      const ladder = hintLadder(item);
      if (item.kind === "mcq" && ladder.length === 0) throw badRequest("There's no hint for this one — trust your reasoning.");
      if (cur.solution || cur.keyPoints || cur.hints.length >= ladder.length) {
        next = { ...cur, hintsExhausted: true };
      } else {
        const hints = [...cur.hints, ladder[cur.hints.length]];
        next = { ...cur, hints, hintsExhausted: hints.length >= ladder.length };
      }
    } else if (item.kind === "mcq") {
      throw badRequest("Pick an answer first — the explanation appears once you submit.");
    } else if (item.kind === "conceptual") {
      if (item.instance.kind !== "conceptual") throw badRequest("Not a conceptual question");
      next = cur.keyPoints ? cur : { ...cur, keyPoints: item.instance.rubric.map((r) => r.trim()).filter(Boolean), hintsExhausted: true };
    } else {
      if (cur.solution) return cur;
      const { submits, failed } = failedAttempts(interviewId, item.id);
      if (submits < 1 && failed < 2 && cur.hints.length < 1) {
        throw conflict("Give it a go first — run your code a couple of times, submit once, or take a hint. Then the full solution unlocks.");
      }
      next = { ...cur, solution: codingSolution(item), hintsExhausted: true };
    }
    db.update(schema.interviewItems)
      .set({ assist: next })
      .where(and(eq(schema.interviewItems.id, item.id), eq(schema.interviewItems.status, "active")))
      .run();
    return next;
  });
}

// ───────────── idle sessions ─────────────

/** Last sign of life in a session: item starts / submits, transcript turns, code runs. */
export function lastActivityAt(interview: Interview): number {
  const times = [Date.parse(interview.startedAt)];
  const items = db
    .select({ startedAt: schema.interviewItems.startedAt, submittedAt: schema.interviewItems.submittedAt })
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.interviewId, interview.id))
    .all();
  for (const i of items) times.push(Date.parse(i.startedAt), i.submittedAt ? Date.parse(i.submittedAt) : 0);
  const lastTurn = db
    .select({ at: schema.transcriptTurns.createdAt })
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, interview.id))
    .orderBy(desc(schema.transcriptTurns.createdAt))
    .limit(1)
    .get();
  const lastRun = db
    .select({ at: schema.codeRuns.createdAt })
    .from(schema.codeRuns)
    .where(eq(schema.codeRuns.interviewId, interview.id))
    .orderBy(desc(schema.codeRuns.createdAt))
    .limit(1)
    .get();
  if (lastTurn) times.push(Date.parse(lastTurn.at));
  if (lastRun) times.push(Date.parse(lastRun.at));
  return Math.max(...times.filter((t) => Number.isFinite(t)));
}

/** Number of answered items (any mode). */
export function answeredCount(interviewId: string): number {
  return (
    db
      .select({ n: count() })
      .from(schema.interviewItems)
      .where(and(eq(schema.interviewItems.interviewId, interviewId), sql`${schema.interviewItems.evaluation} is not null`))
      .get()?.n ?? 0
  );
}
