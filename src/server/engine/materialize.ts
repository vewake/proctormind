import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { GeneratedItemRow, Interview, InterviewItem, Profile } from "@/server/db/schema";
import { newId } from "@/server/auth";
import { instantiateMcq } from "@/server/bank";
import { llmEnabled } from "@/server/llm";
import { notFound } from "@/server/http";
import { getProfile } from "@/server/queries";
import { focusAreasFor } from "@/server/resume/focus";
import type {
  BankItem,
  CodingProblem,
  ConceptualQuestion,
  Difficulty,
  ItemInstance,
  ItemKind,
  McqQuestion,
  Personalization,
  PublicItemContent,
  StoredCodingProblem,
} from "@/lib/types";
import { difficultyToB, fisherInformation, itemParams, thetaToDifficulty } from "./irt";
import { jobContext, kickJobs, obtainGenerated, takeFromUserPool, takeReserved, type GenJob } from "./generation";
import { mcqPersonalization, personalizeCoding, personalizeConceptual, reasonOnly } from "./personalize";
import { pickFromResumeSet, resumeHook } from "./resume-questions";
import { RESUME_WEIGHTS, selectBankItem, type ScoredCandidate } from "./select";
import {
  anchorMentioned,
  buildCandidateProfile,
  getBankIndex,
  isMeaningful,
  itemTagVector,
  matchReason,
  similarity,
  type BankIndex,
  type CandidateProfile,
  type SimilarityResult,
} from "./similarity";
import { patchEngineState, readEngineState, roleOf, type EngineState, type SelectionLog, type SlotSpec } from "./state";
import { hash32, round, unique } from "./util";

/** Everything needed to pick + personalize the next item. */
export interface PrepContext {
  userId: string;
  interview: Interview;
  state: EngineState;
  profile: Profile;
  cp: CandidateProfile;
  idx: BankIndex;
  theta: number;
  usedIds: Set<string>;
  /** prompts/statements already asked in this interview */
  askedPrompts: string[];
}

export interface PreparedItem {
  bankId: string;
  kind: ItemKind;
  difficulty: Difficulty;
  instance: ItemInstance;
  content: PublicItemContent;
  personalization: Personalization | null;
  anchor: string | null;
  log: Omit<SelectionLog, "seq" | "bankId">;
}

export function asDifficulty(n: number): Difficulty {
  return Math.min(5, Math.max(1, Math.round(n))) as Difficulty;
}

// ───────────── content builders ─────────────

export function codingContent(p: CodingProblem | StoredCodingProblem, statement: string): PublicItemContent {
  return {
    kind: "coding",
    title: p.title,
    statement,
    inputFormat: p.inputFormat,
    outputFormat: p.outputFormat,
    constraints: p.constraints,
    examples: p.examples,
    starterCode: p.starterCode,
    topics: p.topics,
  };
}

export function conceptualContent(q: { title: string; topics: string[] }, prompt: string): PublicItemContent {
  return { kind: "conceptual", title: q.title, prompt, topics: q.topics };
}

// ───────────── pool (AI-generated, verified) ─────────────

function anchorReason(cp: CandidateProfile, text: string, kind: ItemKind): string | null {
  const a = cp.anchors.find((x) => anchorMentioned(text, x.name));
  if (!a) return null;
  if (kind === "coding") return a.kind === "project" ? `Set in your ${a.name} project.` : `Set in your work at ${a.name}.`;
  return a.kind === "project" ? `Built from your ${a.name} project.` : `Built from your work at ${a.name}.`;
}

function poolPersonalization(cp: CandidateProfile, sim: SimilarityResult, kind: ItemKind, text: string): Personalization {
  const reason =
    (kind !== "mcq" ? anchorReason(cp, text, kind) : null) ??
    (isMeaningful(sim) ? matchReason(sim.matched, cp) : null) ??
    (cp.hasResume ? "Generated for you from your resume and target role." : "Generated fresh for this session.");
  return { reason, matchedTags: sim.matched.slice(0, 4), reframed: false, generated: true };
}

function warmupReason(cp: CandidateProfile, text: string): string {
  const a = cp.anchors.find((x) => anchorMentioned(text, x.name));
  if (!a) return "A warm-up about your own experience.";
  return a.kind === "project" ? `A warm-up about your ${a.name} project.` : `A warm-up about your work at ${a.name}.`;
}

export function fromPoolRow(
  ctx: PrepContext,
  row: GeneratedItemRow,
  slot: SlotSpec,
  target: Difficulty,
  source: "reserved" | "pool" | "generated",
): PreparedItem | null {
  const data = row.data;
  if (!data || data.kind !== slot.kind) return null;
  const difficulty = asDifficulty(row.difficulty);
  const { a, b } = itemParams(slot.kind, difficulty);
  const base = {
    difficulty,
    kind: slot.kind,
    anchor: null,
    log: {
      source,
      theta: ctx.theta,
      targetDifficulty: target,
      difficulty,
      info: round(fisherInformation(ctx.theta, a, b) / ((a * a) / 4)),
      similarity: null as number | null,
      score: null,
      matchedTags: [] as string[],
    },
  };
  if (data.kind === "coding") {
    const p = data.problem;
    if (ctx.usedIds.has(p.id)) return null;
    const sim = similarity(ctx.cp, itemTagVector({ tags: p.tags, topics: p.topics }), ctx.idx);
    return {
      ...base,
      bankId: p.id,
      instance: { kind: "coding", bankId: p.id, problem: p },
      content: codingContent(p, p.statement),
      personalization: poolPersonalization(ctx.cp, sim, "coding", p.statement),
      log: { ...base.log, similarity: round(sim.score), matchedTags: sim.matched.slice(0, 4) },
    };
  }
  if (data.kind === "mcq") {
    const bankId = row.id.startsWith("gen:") ? row.id : `gen:${row.id}`;
    const sim = similarity(ctx.cp, itemTagVector({ tags: data.tags, topics: data.topics, category: data.category }), ctx.idx);
    return {
      ...base,
      bankId,
      instance: { kind: "mcq", bankId, seed: 0, ...data.instance },
      content: {
        kind: "mcq",
        title: data.title,
        category: data.category,
        prompt: data.instance.prompt,
        options: data.instance.options,
        topics: data.topics,
      },
      personalization: poolPersonalization(ctx.cp, sim, "mcq", data.instance.prompt),
      log: { ...base.log, similarity: round(sim.score), matchedTags: sim.matched.slice(0, 4) },
    };
  }
  const q = data.question;
  if (ctx.usedIds.has(q.id)) return null;
  const sim = similarity(ctx.cp, itemTagVector({ tags: q.tags, topics: q.topics }), ctx.idx);
  return {
    ...base,
    bankId: q.id,
    instance: { kind: "conceptual", bankId: q.id, prompt: q.prompt, rubric: q.rubric, followUps: q.followUps, generated: true },
    content: conceptualContent(q, q.prompt),
    personalization:
      slot.section === "warmup"
        ? { ...poolPersonalization(ctx.cp, sim, "conceptual", q.prompt), reason: warmupReason(ctx.cp, q.prompt) }
        : poolPersonalization(ctx.cp, sim, "conceptual", q.prompt),
    log: { ...base.log, similarity: round(sim.score), matchedTags: sim.matched.slice(0, 4) },
  };
}

// ───────────── curated bank ─────────────

function bankLog(ctx: PrepContext, c: ScoredCandidate, target: Difficulty, source: SelectionLog["source"]): PreparedItem["log"] {
  return {
    source,
    theta: ctx.theta,
    targetDifficulty: target,
    difficulty: c.item.difficulty,
    info: round(c.normInfo),
    similarity: round(c.similarity),
    score: round(c.score),
    matchedTags: c.matched.slice(0, 4),
  };
}

async function fromBank(ctx: PrepContext, c: ScoredCandidate, target: Difficulty): Promise<PreparedItem> {
  const item: BankItem = c.item;
  const sim: SimilarityResult = { score: c.similarity, matched: c.matched };
  const log = bankLog(ctx, c, target, "bank");
  switch (item.kind) {
    case "coding": {
      void item.tests.length; // bank tests are built lazily (20–600 ms) — pay that now, not on the first run
      const p = await personalizeCoding(item, sim, ctx.cp, ctx.state.anchorsUsed);
      return {
        bankId: item.id,
        kind: "coding",
        difficulty: item.difficulty,
        instance: { kind: "coding", bankId: item.id },
        content: codingContent(item, p.text),
        personalization: p.personalization,
        anchor: p.anchor,
        log,
      };
    }
    case "mcq": {
      const q: McqQuestion = item;
      const seed = hash32(`${ctx.state.seed}:${q.id}`) & 0x7fffffff;
      const inst = instantiateMcq(q, seed);
      return {
        bankId: q.id,
        kind: "mcq",
        difficulty: q.difficulty,
        instance: { kind: "mcq", bankId: q.id, seed, ...inst },
        content: { kind: "mcq", title: q.title, category: q.category, prompt: inst.prompt, options: inst.options, topics: q.topics },
        personalization: mcqPersonalization(q.category, sim, ctx.cp),
        anchor: null,
        log,
      };
    }
    case "conceptual": {
      const q: ConceptualQuestion = item;
      const p = await personalizeConceptual(q, sim, ctx.cp, ctx.state.anchorsUsed);
      return {
        bankId: q.id,
        kind: "conceptual",
        difficulty: q.difficulty,
        instance: { kind: "conceptual", bankId: q.id, prompt: p.text, rubric: q.rubric, followUps: q.followUps },
        content: conceptualContent(q, p.text),
        personalization: p.personalization,
        anchor: p.anchor,
        log,
      };
    }
  }
}

/** Resume-mode fallback: bank conceptual question by resume similarity, prefixed with a resume hook. */
function fromBankWithHook(ctx: PrepContext, c: ScoredCandidate, target: Difficulty): PreparedItem | null {
  if (c.item.kind !== "conceptual") return null;
  const q = c.item;
  const sim: SimilarityResult = { score: c.similarity, matched: c.matched };
  const hook = ctx.cp.hasResume ? resumeHook(c.matched, ctx.cp) : null;
  const prompt = hook ? `${hook} ${q.prompt}` : q.prompt;
  const personalization: Personalization | null =
    reasonOnly(sim, ctx.cp) ??
    (hook ? { reason: `${hook.replace(/\.$/, "")} — this builds on it.`, matchedTags: c.matched.slice(0, 4), reframed: false } : null);
  return {
    bankId: q.id,
    kind: "conceptual",
    difficulty: q.difficulty,
    instance: { kind: "conceptual", bankId: q.id, prompt, rubric: q.rubric, followUps: q.followUps },
    content: conceptualContent(q, prompt),
    personalization,
    anchor: null,
    log: bankLog(ctx, c, target, "template"),
  };
}

// ───────────── slot preparation ─────────────

/** Warm-up opens on the candidate's most substantial project (or job). */
function warmupAnchor(cp: CandidateProfile): string | undefined {
  return (cp.anchors.find((a) => a.kind === "project") ?? cp.anchors[0])?.name;
}

/**
 * Pick the item for one plan slot. AI generation is the source whenever the LLM is enabled:
 *   resume slots: pre-generated resume set →
 *   reserved (generated for this interview in the background) → user pool → on-demand generation
 *   (waits for in-flight jobs, ≤ 2 attempts) →
 *   curated bank — only offline (LLM disabled) or when generation failed ("degraded", logged loudly).
 * Returns null when nothing can fill the slot.
 */
export async function prepareSlot(ctx: PrepContext, slot: SlotSpec): Promise<PreparedItem | null> {
  const warmup = slot.section === "warmup";
  const target: Difficulty = warmup ? 1 : thetaToDifficulty(ctx.theta);

  if (slot.section === "resume" || slot.section === "behavioral") {
    const pick = pickFromResumeSet(ctx.state.resumeSet, ctx.usedIds, ctx.theta, ctx.state.seed, {
      anchorsUsed: ctx.state.anchorsUsed,
      askedPrompts: ctx.askedPrompts,
    });
    if (pick) {
      const { question: q, anchor, reason } = pick.entry;
      const sim = similarity(ctx.cp, itemTagVector({ tags: q.tags, topics: q.topics }), ctx.idx);
      const anchorInfo = anchor ? ctx.cp.anchors.find((a) => a.name === anchor) : undefined;
      const fallbackReason =
        (anchorInfo
          ? anchorInfo.kind === "project"
            ? `Built from your ${anchorInfo.name} project.`
            : `Built from your work at ${anchorInfo.name}.`
          : null) ??
        (isMeaningful(sim) ? matchReason(sim.matched, ctx.cp) : null) ??
        "Built from your resume.";
      return {
        bankId: q.id,
        kind: "conceptual",
        difficulty: asDifficulty(q.difficulty),
        instance: { kind: "conceptual", bankId: q.id, prompt: q.prompt, rubric: q.rubric, followUps: q.followUps, generated: true },
        content: conceptualContent(q, q.prompt),
        personalization: { reason: reason ?? fallbackReason, matchedTags: sim.matched.slice(0, 4), reframed: false, generated: true },
        anchor,
        log: {
          source: "resume-set",
          theta: ctx.theta,
          targetDifficulty: target,
          difficulty: q.difficulty,
          info: round(pick.normInfo),
          similarity: round(sim.score),
          score: round(pick.score),
          matchedTags: sim.matched.slice(0, 4),
        },
      };
    }
  }

  const reserved = takeReserved(ctx.interview.id, slot, target, ctx.usedIds);
  if (reserved) {
    const p = fromPoolRow(ctx, reserved, slot, target, "reserved");
    if (p) return p;
  }
  const pooled = takeFromUserPool(ctx.interview, ctx.cp, slot, target);
  if (pooled) {
    const p = fromPoolRow(ctx, pooled, slot, target, "pool");
    if (p) return p;
  }

  if (llmEnabled()) {
    const t0 = Date.now();
    const row = await obtainGenerated({
      interview: ctx.interview,
      base: jobContext(ctx.interview, ctx.profile, ctx.cp),
      slot,
      target,
      anchor: warmup ? warmupAnchor(ctx.cp) : undefined,
      usedIds: ctx.usedIds,
    });
    if (row) {
      const p = fromPoolRow(ctx, row, slot, target, "generated");
      if (p) return p;
    }
    console.error(
      `[engine] DEGRADED MODE: generation failed or timed out after ${Math.round((Date.now() - t0) / 1000)} s for ` +
        `${slot.kind}${slot.category ? `/${slot.category}` : ""} slot (interview ${ctx.interview.id}) — serving a curated bank question`,
    );
  }

  const hooked = slot.section === "resume" || slot.section === "behavioral" || warmup;
  const candidate = selectBankItem({
    kind: slot.kind,
    category: slot.category,
    section: slot.section,
    // the warm-up aims at an easy question regardless of θ
    theta: warmup ? difficultyToB(1) : ctx.theta,
    cp: ctx.cp,
    idx: ctx.idx,
    usedIds: ctx.usedIds,
    recentIds: new Set(ctx.state.recentBankIds),
    seed: ctx.state.seed,
    weights: hooked ? RESUME_WEIGHTS : undefined,
  });
  if (!candidate) return null;
  if (hooked) return fromBankWithHook(ctx, candidate, target);
  return fromBank(ctx, candidate, target);
}

/**
 * Background generation for plan slot `slotIndex`, targeting the current θ. With `spread`, a coding slot
 * gets d-1/d/d+1 (in the order d, d+1, d-1) so whatever the candidate's ability turns out to be, a fitting
 * problem is ready. Deduped against reserved items and in-flight jobs.
 */
export function kickSlot(ctx: PrepContext, slotIndex: number, opts: { spread?: boolean } = {}): void {
  if (!llmEnabled()) return;
  const slot = ctx.state.slots[slotIndex];
  if (!slot || slot.section === "resume" || slot.section === "behavioral") return;
  const d = slot.section === "warmup" ? 1 : thetaToDifficulty(ctx.theta);
  const anchors = ctx.cp.anchors.map((a) => a.name);
  const jobs: (GenJob & { exact?: boolean })[] =
    opts.spread && slot.kind === "coding"
      ? unique([d, Math.min(5, d + 1), Math.max(1, d - 1)]).map((difficulty, i) => ({
          kind: "coding" as const,
          difficulty: difficulty as Difficulty,
          anchor: anchors.length ? anchors[(slotIndex + i) % anchors.length] : undefined,
          exact: true,
        }))
      : [
          {
            kind: slot.kind,
            difficulty: d,
            category: slot.category,
            anchor: slot.section === "warmup" ? warmupAnchor(ctx.cp) : undefined,
          },
        ];
  try {
    kickJobs(ctx.interview, jobContext(ctx.interview, ctx.profile, ctx.cp), jobs);
  } catch (err) {
    console.warn(`[engine] background generation for slot ${slotIndex} could not start: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ───────────── persistence ─────────────

export function getItemOr404(interviewId: string, itemId: string): InterviewItem {
  const row = db
    .select()
    .from(schema.interviewItems)
    .where(and(eq(schema.interviewItems.id, itemId), eq(schema.interviewItems.interviewId, interviewId)))
    .get();
  if (!row) throw notFound("Question not found in this interview");
  return row;
}

export function getInterviewRow(interviewId: string): Interview {
  const row = db.select().from(schema.interviews).where(eq(schema.interviews.id, interviewId)).get();
  if (!row) throw notFound("Interview not found");
  return row;
}

export function loadItems(interviewId: string): InterviewItem[] {
  return db
    .select()
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.interviewId, interviewId))
    .orderBy(asc(schema.interviewItems.seq))
    .all();
}

/** Store the prepared item (active) and log the selection; `slot` is appended to the plan first (practice). */
export function insertPrepared(interviewId: string, seq: number, p: PreparedItem, appendSlot?: SlotSpec): InterviewItem {
  const id = newId("it_");
  db.insert(schema.interviewItems)
    .values({
      id,
      interviewId,
      seq,
      bankId: p.bankId,
      kind: p.kind,
      difficulty: p.difficulty,
      status: "active",
      instance: p.instance,
      content: p.content,
      personalization: p.personalization,
      draft: null,
      response: null,
      evaluation: null,
      score: null,
    })
    .run();
  patchEngineState(interviewId, (s) => ({
    ...s,
    slots: appendSlot ? [...s.slots, appendSlot] : s.slots,
    anchorsUsed: p.anchor ? unique([...s.anchorsUsed, p.anchor]) : s.anchorsUsed,
    selections: [...s.selections, { seq, bankId: p.bankId, ...p.log }],
  }));
  return db.select().from(schema.interviewItems).where(eq(schema.interviewItems.id, id)).get()!;
}

/**
 * Materialize the next plan slot. Slots nothing can fill (empty bank/pool for that kind) are dropped
 * from the plan so `totalItems` stays honest. Returns null when the plan is exhausted.
 */
export async function materializeNext(ctx: PrepContext): Promise<InterviewItem | null> {
  const items = loadItems(ctx.interview.id);
  const seq = items.length + 1;
  ctx.usedIds = new Set(items.map((i) => i.bankId));
  ctx.askedPrompts = items.map((i) => (i.content.kind === "coding" ? i.content.statement : i.content.prompt));
  while (items.length < ctx.state.slots.length) {
    const slotIndex = items.length;
    const slot = ctx.state.slots[slotIndex];
    const prepared = await prepareSlot(ctx, slot);
    if (prepared) {
      const row = insertPrepared(ctx.interview.id, seq, prepared);
      kickSlot(ctx, slotIndex + 1);
      return row;
    }
    console.warn(`[engine] no item available for slot ${slotIndex} (${slot.kind}/${slot.section}); dropping it`);
    ctx.state = patchEngineState(ctx.interview.id, (s) => ({ ...s, slots: s.slots.filter((_, i) => i !== slotIndex) }));
  }
  return null;
}

// ───────────── context helpers ─────────────

/**
 * Candidate profile for an interview: focus areas come from the INTERVIEW's role (a per-session role override
 * must win over the profile's cached focus areas, which were computed for the profile's role) + the resume.
 */
export function candidateProfileFor(profile: Profile, interview: Pick<Interview, "roleId" | "targetRole">): CandidateProfile {
  const resume = profile.resume ?? null;
  const focusAreas = focusAreasFor(resume, roleOf(interview), profile.experienceLevel);
  return buildCandidateProfile({ resume, focusAreas, targetRole: interview.targetRole });
}

/** PrepContext for an interview row as it is now (fresh engine state, θ and candidate profile). */
export function prepContextFor(interview: Interview, profile: Profile = getProfile(interview.userId)): PrepContext {
  return buildPrepContext({ interview, state: readEngineState(interview), profile, cp: candidateProfileFor(profile, interview) });
}

export function buildPrepContext(o: {
  interview: Interview;
  state: EngineState;
  profile: Profile;
  cp: CandidateProfile;
}): PrepContext {
  return {
    userId: o.interview.userId,
    interview: o.interview,
    state: o.state,
    profile: o.profile,
    cp: o.cp,
    idx: getBankIndex(),
    theta: o.interview.theta,
    usedIds: new Set(),
    askedPrompts: [],
  };
}
