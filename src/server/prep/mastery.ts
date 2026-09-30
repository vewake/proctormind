import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getProfile } from "@/server/queries";
import { PRIOR_MEAN, difficultyToB } from "@/server/engine/irt";
import { PRACTICE_TOPICS, matchRolePreset, practiceTopic, rolePreset, type PracticeTopic } from "@/lib/roles";
import {
  practiceDifficultyFor,
  practiceHref,
  type MasteryStatus,
  type MasteryView,
  type ReviewCard,
  type TopicMastery,
} from "@/lib/prep";
import type { Difficulty, ItemKind, PracticeDifficulty, RoleId } from "@/lib/types";
import { DAY_MS, clamp, sigmoid } from "./util";

/**
 * Topic mastery + the spaced-repetition review queue, derived read-only from everything the user has answered
 * (interview_items across all sessions). Nothing is written on submit, so the engine needs no hooks:
 *
 * - Each item maps to 1–2 practice topics (the practice slot's topic when logged, else tags / MCQ category).
 * - Per topic, a small Elo-style ability (θ) is updated in answer order: θ += K·(score − P(correct)), where
 *   P = σ(1.2·(θ − b)) and b is the item difficulty on the engine's IRT scale. The prior is the user's overall
 *   ability. Old evidence fades toward the prior (forgetting), and `level` = P(solving a target-level question).
 * - Every missed item (score < 0.6 or skipped) becomes a review card: due a day later; a later success on the
 *   same topic (at ≥ the card's difficulty − 1) or an "I've got it" mark pushes it out 3 → 7 → 16 days, a
 *   miss resets it to 1 day. Three successful reviews clear it.
 */

const A = 1.2;
const SOLVED_AT = 0.7;
const MISSED_BELOW = 0.6;
const INTERVALS = [1, 3, 7, 16];
const CLEAR_AFTER = 3;
/** days for old evidence to fade halfway back to the prior */
const FORGET_HALF_LIFE_DAYS = 35;

export interface AnsweredItem {
  id: string;
  interviewId: string;
  bankId: string;
  kind: ItemKind;
  difficulty: Difficulty;
  status: "active" | "submitted" | "skipped";
  /** 0..1 (skipped = 0) */
  score: number | null;
  title: string;
  topics: string[];
  category: string | null;
  at: string;
  startedAt: string;
  submittedAt: string | null;
  /** practice topic the slot was generated for, when the engine logged one */
  loggedTopic: string | null;
}

export type AnsweredItems = { items: AnsweredItem[]; latestTheta: number | null };

// ───────────────────────────── item → practice topics ─────────────────────────────

const INDEX = PRACTICE_TOPICS.map((t) => ({
  t,
  tags: new Set<string>(t.tags),
  cats: new Set<string>(t.mcqCategories ?? []),
  coding: new Set<string>(t.codingTopics ?? []),
}));

/** Practice topic ids an answered item counts toward (best 1–2 matches; [] when nothing fits). */
export function topicsForItem(item: { kind: ItemKind; topics: string[]; category?: string | null; loggedTopic?: string | null }): string[] {
  if (item.loggedTopic && practiceTopic(item.loggedTopic)) return [item.loggedTopic];
  const raw = new Set(item.topics.map((t) => t.toLowerCase()));
  const scored: { id: string; score: number }[] = [];
  for (const { t, tags, cats, coding } of INDEX) {
    if (!t.kinds.includes(item.kind)) continue;
    let score = 0;
    for (const r of raw) {
      if (tags.has(r)) score += 2;
      if (coding.has(r)) score += 2;
    }
    if (item.kind === "mcq" && item.category) {
      if (!cats.has(item.category)) continue;
      score += 1;
    }
    if (score > 0) scored.push({ id: t.id, score });
  }
  if (!scored.length) return [];
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].score;
  return scored.filter((s) => s.score >= best - 1 && s.score >= best * 0.6).slice(0, 2).map((s) => s.id);
}

// ───────────────────────────── loading ─────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Every item the user has been served, oldest first, with logged practice topics. */
export function loadAnsweredItems(userId: string): AnsweredItems {
  const interviews = db
    .select({
      id: schema.interviews.id,
      engineState: schema.interviews.engineState,
      theta: schema.interviews.theta,
      startedAt: schema.interviews.startedAt,
    })
    .from(schema.interviews)
    .where(eq(schema.interviews.userId, userId))
    .all();
  if (!interviews.length) return { items: [], latestTheta: null };

  const logged = new Map<string, string>(); // `${interviewId}:${seq}` → topic
  for (const iv of interviews) {
    const engine = isRecord(iv.engineState) ? iv.engineState.engine : null;
    const selections = isRecord(engine) && Array.isArray(engine.selections) ? engine.selections : [];
    for (const s of selections) {
      if (isRecord(s) && typeof s.seq === "number" && typeof s.topic === "string" && s.topic) {
        logged.set(`${iv.id}:${s.seq}`, s.topic);
      }
    }
  }
  const latest = [...interviews].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

  const rows = db
    .select({
      id: schema.interviewItems.id,
      interviewId: schema.interviewItems.interviewId,
      seq: schema.interviewItems.seq,
      bankId: schema.interviewItems.bankId,
      kind: schema.interviewItems.kind,
      difficulty: schema.interviewItems.difficulty,
      status: schema.interviewItems.status,
      score: schema.interviewItems.score,
      content: schema.interviewItems.content,
      startedAt: schema.interviewItems.startedAt,
      submittedAt: schema.interviewItems.submittedAt,
    })
    .from(schema.interviewItems)
    .innerJoin(schema.interviews, eq(schema.interviews.id, schema.interviewItems.interviewId))
    .where(eq(schema.interviews.userId, userId))
    .all();

  const items: AnsweredItem[] = rows
    .map((r) => ({
      id: r.id,
      interviewId: r.interviewId,
      bankId: r.bankId,
      kind: r.kind,
      difficulty: clamp(Math.round(r.difficulty), 1, 5) as Difficulty,
      status: r.status,
      score: r.status === "skipped" ? 0 : r.score,
      title: r.content.title,
      topics: r.content.topics ?? [],
      category: r.content.kind === "mcq" ? r.content.category : null,
      at: r.submittedAt ?? r.startedAt,
      startedAt: r.startedAt,
      submittedAt: r.submittedAt ?? null,
      loggedTopic: logged.get(`${r.interviewId}:${r.seq}`) ?? null,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));
  return { items, latestTheta: latest ? latest.theta : null };
}

// ───────────────────────────── mastery ─────────────────────────────

interface TopicState {
  theta: number;
  n: number;
  solved: number;
  last: string | null;
  history: number[];
}

function statusFor(level: number, attempts: number): MasteryStatus {
  if (attempts === 0) return "new";
  if (level < 0.45) return "weak";
  if (level < 0.72) return "developing";
  return "strong";
}

/** Practice difficulty to train a topic at, given the chance of handling the target level. */
function trainingDifficulty(level: number, attempts: number, target: Difficulty): PracticeDifficulty {
  if (attempts === 0) return "adaptive";
  const step = level < 0.45 ? -1 : level > 0.8 ? 1 : 0;
  return practiceDifficultyFor(clamp(target + step, 1, 5));
}

function planFocus(userId: string): { focus: string[]; targetLevel: Difficulty | null; roleId: RoleId | null } {
  const plan = db.select().from(schema.prepPlans).where(eq(schema.prepPlans.userId, userId)).get();
  return plan ? { focus: plan.focusTopics, targetLevel: plan.targetLevel, roleId: plan.roleId } : { focus: [], targetLevel: null, roleId: null };
}

export function defaultTargetLevel(level: string): Difficulty {
  return level === "senior" || level === "mid" ? 4 : 3;
}

/**
 * Mastery for every practice topic relevant to the role (plus any the user has touched) and the review queue.
 * Synchronous and cheap (a few SQLite reads). `answered`: the user's items when the caller already loaded them
 * (the item scan is the expensive part — a long history means large rows).
 */
export function getMastery(
  userId: string,
  opts: { roleId?: RoleId; targetLevel?: Difficulty; now?: number; answered?: AnsweredItems } = {},
): MasteryView {
  const now = opts.now ?? Date.now();
  const profile = getProfile(userId);
  const plan = planFocus(userId);
  const roleId = opts.roleId ?? plan.roleId ?? profile.roleId ?? matchRolePreset(profile.targetRole);
  const targetLevel = opts.targetLevel ?? plan.targetLevel ?? defaultTargetLevel(profile.experienceLevel);
  const preset = rolePreset(roleId);
  const { items, latestTheta } = opts.answered ?? loadAnsweredItems(userId);
  const prior = latestTheta ?? PRIOR_MEAN[profile.experienceLevel] ?? 0;
  const bTarget = difficultyToB(targetLevel);

  const states = new Map<string, TopicState>();
  const topicOf = new Map<string, string[]>();
  for (const it of items) {
    const ids = topicsForItem(it);
    topicOf.set(it.id, ids);
    if (it.status === "active" || it.score == null) continue;
    for (const id of ids) {
      const s = states.get(id) ?? { theta: prior, n: 0, solved: 0, last: null, history: [] };
      const p = sigmoid(A * (s.theta - difficultyToB(it.difficulty)));
      const k = 0.9 / (1 + 0.25 * s.n);
      s.theta = clamp(s.theta + k * (it.score - p), -3.5, 3.5);
      s.n++;
      if (it.score >= SOLVED_AT) s.solved++;
      s.last = it.at;
      s.history.push(s.theta);
      states.set(id, s);
    }
  }

  // the plan's focus topics belong to the plan's role — another role gets its own preset topics
  const planTopics = plan.roleId === roleId ? plan.focus : [];
  const focus = new Set(planTopics.length ? planTopics : preset.practiceTopics);
  const relevant = new Set<string>([...focus, ...preset.practiceTopics, ...states.keys()]);
  const topics: TopicMastery[] = [];
  for (const id of relevant) {
    const t = practiceTopic(id);
    if (!t) continue;
    const s = states.get(id);
    const days = s?.last ? Math.max(0, (now - Date.parse(s.last)) / DAY_MS) : 0;
    const keep = 2 ** (-days / FORGET_HALF_LIFE_DAYS);
    const theta = s ? prior + (s.theta - prior) * (0.35 + 0.65 * keep) : prior;
    const level = sigmoid(A * (theta - bTarget));
    const attempts = s?.n ?? 0;
    const back = s && s.history.length > 3 ? s.history[s.history.length - 4] : prior;
    const delta = s ? s.theta - back : 0;
    topics.push({
      topicId: id,
      label: t.label,
      group: t.group,
      level,
      confidence: s ? clamp(attempts / 5, 0, 1) * (0.4 + 0.6 * keep) : 0,
      attempts,
      solved: s?.solved ?? 0,
      lastPracticed: s?.last ?? null,
      trend: attempts < 2 ? "flat" : delta > 0.15 ? "up" : delta < -0.15 ? "down" : "flat",
      status: statusFor(level, attempts),
      focus: focus.has(id),
      practiceHref: practiceHref({
        topics: [id],
        difficulty: trainingDifficulty(level, attempts, targetLevel),
        kinds: defaultKinds(t),
        role: roleId,
      }),
    });
  }
  topics.sort((a, b) => Number(b.focus) - Number(a.focus) || a.level - b.level || a.label.localeCompare(b.label));

  return { roleId, targetLevel, topics, review: buildReviewQueue(userId, items, topicOf, now, roleId) };
}

/** Kinds to practise a topic with: coding when it has coding, else what it supports. */
function defaultKinds(t: PracticeTopic): ItemKind[] {
  if (t.kinds.includes("coding")) return ["coding"];
  return t.kinds.filter((k) => k !== "coding");
}

// ───────────────────────────── review queue ─────────────────────────────

function reviewMarks(userId: string): Map<string, { outcome: "knew" | "shaky"; at: string }[]> {
  const rows = db.select().from(schema.reviewMarks).where(eq(schema.reviewMarks.userId, userId)).all();
  const out = new Map<string, { outcome: "knew" | "shaky"; at: string }[]>();
  for (const r of rows) {
    const list = out.get(r.itemId) ?? [];
    list.push({ outcome: r.outcome, at: r.createdAt });
    out.set(r.itemId, list);
  }
  return out;
}

function buildReviewQueue(
  userId: string,
  items: AnsweredItem[],
  topicOf: Map<string, string[]>,
  now: number,
  roleId: RoleId,
): ReviewCard[] {
  const marks = reviewMarks(userId);
  // latest miss per question (the same bank item can be served more than once)
  const misses = new Map<string, AnsweredItem>();
  for (const it of items) {
    if (it.status === "active" || it.score == null) continue;
    if (it.score < MISSED_BELOW) misses.set(it.bankId, it);
  }
  // answered items by question and by topic (answer order), so each card only looks at its own evidence
  const byQuestion = new Map<string, AnsweredItem[]>();
  const byTopic = new Map<string, AnsweredItem[]>();
  const push = (m: Map<string, AnsweredItem[]>, k: string, it: AnsweredItem) => {
    const list = m.get(k);
    if (list) list.push(it);
    else m.set(k, [it]);
  };
  for (const it of items) {
    if (it.status === "active" || it.score == null) continue;
    push(byQuestion, it.bankId, it);
    for (const t of topicOf.get(it.id) ?? []) push(byTopic, t, it);
  }
  const cards: ReviewCard[] = [];
  for (const miss of misses.values()) {
    const topics = topicOf.get(miss.id) ?? [];
    const topicId = topics[0] ?? null;
    // events after the miss: later attempts on the same question or topic, and self-reported reviews of this item
    const events: { at: string; ok: boolean }[] = [];
    const seen = new Set<string>();
    const later = (list: AnsweredItem[] | undefined, fits: (it: AnsweredItem) => boolean) => {
      for (const it of list ?? []) {
        if (it.at <= miss.at || seen.has(it.id) || !fits(it)) continue;
        seen.add(it.id);
        events.push({ at: it.at, ok: (it.score ?? 0) >= SOLVED_AT });
      }
    };
    later(byQuestion.get(miss.bankId), () => true);
    if (topicId != null) later(byTopic.get(topicId), (it) => it.difficulty >= miss.difficulty - 1);
    for (const m of marks.get(miss.id) ?? []) events.push({ at: m.at, ok: m.outcome === "knew" });
    events.sort((a, b) => a.at.localeCompare(b.at));

    let reps = 0;
    let interval = INTERVALS[0];
    let due = Date.parse(miss.at) + interval * DAY_MS;
    for (const e of events) {
      const t = Date.parse(e.at);
      // reviewing well before it's due counts for less: only a success on the due day or later moves it on
      if (e.ok) {
        if (t < due - 0.5 * DAY_MS && reps > 0) continue;
        reps++;
        interval = INTERVALS[Math.min(reps, INTERVALS.length - 1)];
      } else {
        reps = 0;
        interval = INTERVALS[0];
      }
      due = t + interval * DAY_MS;
    }
    const topic = topicId ? practiceTopic(topicId) : null;
    cards.push({
      itemId: miss.id,
      interviewId: miss.interviewId,
      title: miss.title,
      kind: miss.kind,
      difficulty: miss.difficulty,
      topicId,
      topicLabel: topic?.label ?? null,
      missedAt: miss.at,
      dueAt: new Date(due).toISOString(),
      intervalDays: interval,
      reps,
      status: reps >= CLEAR_AFTER ? "cleared" : due <= now ? "due" : "upcoming",
      score: miss.status === "skipped" ? null : Math.round((miss.score ?? 0) * 100),
      reason: miss.status === "skipped" ? "skipped" : (miss.score ?? 0) < 0.3 ? "wrong" : "partial",
      practiceHref: practiceHref({
        topics: topicId ? [topicId] : [],
        difficulty: practiceDifficultyFor(miss.difficulty),
        kinds: [miss.kind],
        role: roleId,
      }),
    });
  }
  const rank = { due: 0, upcoming: 1, cleared: 2 } as const;
  return cards.sort((a, b) => rank[a.status] - rank[b.status] || a.dueAt.localeCompare(b.dueAt));
}
