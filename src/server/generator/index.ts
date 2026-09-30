import "server-only";
import type {
  CodingProblem,
  ConceptualQuestion,
  Difficulty,
  McqCategory,
  McqInstance,
  RoleId,
  StoredCodingProblem,
} from "@/lib/types";
import type { GeneratedItemRow } from "../db/schema";
import { llmEnabled } from "../llm";
import { generateCodingDetailed, prepareScalingCached, withCodingSlot } from "./coding";
import { generateConceptualDetailed } from "./conceptual";
import { generateMcqDetailed } from "./mcq";
import {
  awaitPoolItem as awaitPoolItemImpl,
  generateItem as generateItemImpl,
  pregenerateForInterview as pregenerateImpl,
  takeFromPool as takeFromPoolImpl,
  warmPool as warmPoolImpl,
  type SlotRequest,
} from "./pool";
import { mcqCategoryFor as mcqCategoryForImpl } from "./mcq";
import { spendGeneration } from "./budget";
import { sandboxAvailable } from "./sandbox";
import type { GenerationContext } from "./types";

/**
 * AI question generation with verification, plus the per-user pool of ready items.
 * See docs/ARCHITECTURE.md → "AI-generated questions". Everything generated here is verified before
 * it is returned (coding: in the sandbox; MCQ: independent solve + Python for numeric categories).
 */

export type { GenerationContext } from "./types";
export type { SlotRequest } from "./pool";
/** θ of the user's latest scored interview (for `roleId` only, when given) — a starting point for practice */
export { latestTheta } from "./context";

/** Is AI generation usable right now (LLM enabled + sandbox available for coding)? */
export async function generationAvailable(kind: "coding" | "mcq" | "conceptual"): Promise<boolean> {
  if (!llmEnabled()) return false;
  if (kind === "coding") return sandboxAvailable();
  return true;
}

/**
 * Generate + verify one coding problem. Null when generation or verification fails. Slow (~20–120 s,
 * median ~35 s). Process-wide at most 2 coding generations run at a time (further calls queue).
 */
export async function generateCodingProblem(ctx: GenerationContext): Promise<StoredCodingProblem | null> {
  if (!(await generationAvailable("coding"))) return null;
  if (!spendGeneration(ctx.userId, "coding")) return null;
  const { problem } = await withCodingSlot(() => generateCodingDetailed(ctx));
  return problem;
}

/**
 * MCQ category for a context without an explicit one: one of the practice topic's categories (ctx.topic),
 * else a weighted pick from the role's categories (ctx.roleId, else matched from ctx.targetRole).
 */
export function mcqCategoryFor(ctx: Pick<GenerationContext, "topic" | "roleId" | "targetRole">): McqCategory {
  return mcqCategoryForImpl(ctx);
}

/** Generate + self-verify one MCQ. Null on failure. (~5–20 s) */
export async function generateMcq(
  ctx: GenerationContext & { category: McqCategory },
): Promise<{ title: string; topics: string[]; tags: string[]; instance: McqInstance } | null> {
  if (!llmEnabled()) return null;
  if (!spendGeneration(ctx.userId, "mcq")) return null;
  const { mcq } = await generateMcqDetailed(ctx);
  return mcq;
}

/** Generate one resume/role-conditioned conceptual question with a rubric. Null on failure. (~3–8 s) */
export async function generateConceptual(ctx: GenerationContext): Promise<ConceptualQuestion | null> {
  if (!llmEnabled()) return null;
  if (!spendGeneration(ctx.userId, "conceptual")) return null;
  const { question } = await generateConceptualDetailed(ctx);
  return question;
}

/**
 * Build a `scaling` block for a generated problem by running its Python input generator in the sandbox
 * (one run for all sizes; cached per problem). Undefined when the problem has no generator or it fails.
 */
export async function prepareScaling(problem: StoredCodingProblem): Promise<CodingProblem["scaling"]> {
  if (!problem.scalingGenerator) return undefined;
  if (!(await sandboxAvailable())) return undefined;
  return prepareScalingCached(problem);
}

/**
 * Take the best matching "ready" item from the user's pool (marks it used by `interviewId`). Null if none fits.
 * difficulty matches within ±1; `roleId` restricts to items generated for that role (rows without a role count
 * as "swe"; omitted = any role). Items reserved for `interviewId` (pregenerateForInterview) come first, then
 * the practice `topic` (generated for it, then sharing its tags; `topicStrict` drops everything else), exact
 * difficulty, tag overlap with `preferTags`, recency. Items reserved by another active interview are skipped.
 */
export function takeFromPool(opts: {
  userId: string;
  kind: "coding" | "mcq" | "conceptual";
  difficulty: Difficulty;
  preferTags: string[];
  category?: McqCategory;
  interviewId: string;
  /** only items generated for this role (rows without a role count as "swe") */
  roleId?: RoleId;
  /** preferred practice topic id (exact-topic items rank first; not a hard filter) */
  topic?: string;
  /** with `topic`: only items generated for the topic or sharing its tags */
  topicStrict?: boolean;
}): GeneratedItemRow | null {
  try {
    return takeFromPoolImpl(opts);
  } catch (err) {
    console.warn(`[generator] takeFromPool failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * Fire-and-forget: top up the user's pool in the background for a role (default: the profile's), one run
 * per user at a time (later calls queue, the latest per role + topics wins). `topics` (practice topic ids)
 * spreads the slots over those topics. `light` (default: on for another role than the profile's or with
 * topics) = MCQ + conceptual first, then a single coding problem.
 * Call after onboarding completes, after a role switch and after each interview item is served.
 */
export function warmPool(
  userId: string,
  opts?: {
    kinds?: ("coding" | "mcq" | "conceptual")[];
    difficulty?: Difficulty;
    roleId?: RoleId;
    topics?: string[];
    light?: boolean;
  },
): void {
  warmPoolImpl(userId, opts);
}

/**
 * Generate one verified item for a slot of `interviewId` now (for "generation first" selection). The row is
 * stamped with ctx.roleId (else the role matched from ctx.targetRole) and ctx.topic; an MCQ without a
 * `category` gets one from the topic / role (mcqCategoryFor).
 * Resolves with the stored row — status "used" by the interview, same shape as takeFromPool — or null on
 * failure / after `timeoutMs`. A late result is kept: stored "ready" and reserved for the same interview.
 * Typical latency: conceptual ~4 s, MCQ ~3–10 s, coding ~20–120 s (median ~35 s).
 */
export async function generateItem(opts: {
  ctx: GenerationContext;
  kind: "coding" | "mcq" | "conceptual";
  /** required for kind "mcq" */
  category?: McqCategory;
  interviewId: string;
  timeoutMs?: number;
}): Promise<GeneratedItemRow | null> {
  try {
    return await generateItemImpl(opts);
  } catch (err) {
    console.warn(`[generator] generateItem failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * Pre-generate the planned slots of an interview (fire-and-forget safe: the promise never rejects).
 * Free pool items that fit a slot are reserved for the interview immediately (status "ready",
 * usedInInterviewId = interviewId); the other slots are generated in parallel (coding ≤ 2 at a time) and
 * stored reserved the same way. Consume with takeFromPool / awaitPoolItem passing the same interviewId —
 * reserved rows rank first there. Reservations lapse when the interview is no longer "active".
 * Resolves with every reserved row; `onReady` fires per row as it lands (e.g. to record ids in engine state).
 */
export function pregenerateForInterview(opts: {
  userId: string;
  interviewId: string;
  /** slot.difficulty per slot; `ctx.difficulty` is ignored */
  slots: SlotRequest[];
  /** overrides for the context built from the user's profile (e.g. focusTags, avoidTitles, targetRole) */
  ctx?: Partial<GenerationContext>;
  onReady?: (row: GeneratedItemRow, slot: SlotRequest) => void;
}): Promise<GeneratedItemRow[]> {
  return pregenerateImpl(opts).catch((err: unknown) => {
    console.warn(`[generator] pregenerateForInterview failed: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  });
}

/**
 * takeFromPool; if nothing fits yet, wait up to `timeoutMs` for generations already in flight for this
 * user + kind (pre-generated for this interview, or background top-ups) and take the result. Never starts
 * a generation itself. Null when nothing arrived in time.
 */
export async function awaitPoolItem(opts: {
  userId: string;
  kind: "coding" | "mcq" | "conceptual";
  difficulty: Difficulty;
  preferTags: string[];
  category?: McqCategory;
  interviewId: string;
  roleId?: RoleId;
  topic?: string;
  topicStrict?: boolean;
  timeoutMs: number;
}): Promise<GeneratedItemRow | null> {
  try {
    return await awaitPoolItemImpl(opts);
  } catch (err) {
    console.warn(`[generator] awaitPoolItem failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
