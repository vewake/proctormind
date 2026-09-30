import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { Interview } from "@/server/db/schema";
import { matchRolePreset } from "@/lib/roles";
import type { ConceptualQuestion, Difficulty, ItemKind, McqCategory, RoleId } from "@/lib/types";

/**
 * Engine scratch state, stored under `interviews.engineState.engine` (namespaced so other modules
 * can keep their own keys in the same JSON column without collisions).
 */

export type SlotSection = "warmup" | "aptitude" | "cs" | "coding" | "conceptual" | "resume" | "behavioral" | "practice";

export interface SlotSpec {
  kind: ItemKind;
  section: SlotSection;
  /** MCQ category this slot prefers (relaxed when the bank has none left) */
  category?: McqCategory;
  /** practice: target difficulty chosen when the slot was appended */
  difficulty?: Difficulty;
  /** practice: PracticeTopicId (src/lib/roles.ts) the slot is about */
  topic?: string;
}

/**
 * pool/reserved/generated/resume-set are AI-generated; bank/template are curated fallbacks (degraded or offline);
 * review = a practice item the candidate missed earlier, served again (generation budget used up).
 */
export type SelectionSource = "reserved" | "pool" | "generated" | "resume-set" | "bank" | "template" | "review";

/** Why an item was picked — kept for debugging / reports. */
export interface SelectionLog {
  seq: number;
  source: SelectionSource;
  bankId: string;
  theta: number;
  targetDifficulty: number;
  difficulty: number;
  /** normalized Fisher information at θ (0..1), null when not applicable */
  info: number | null;
  similarity: number | null;
  score: number | null;
  matchedTags: string[];
  /** practice topic id of the slot (null outside practice / role-mix slots) */
  topic?: string | null;
}

/** A resume-mode question generated at creation time (by the generator, our own LLM prompt, or neither). */
export interface ResumeSetEntry {
  question: ConceptualQuestion;
  source: "generator" | "engine";
  anchor: string | null;
  reason: string | null;
}

/** Practice-mode bookkeeping (open-ended sessions). */
export interface PracticeState {
  /** slots.length when the settings last changed — kind/topic rotation counts from here */
  mixSince: number;
}

export interface EngineState {
  v: 1;
  seed: number;
  slots: SlotSpec[];
  priorMean: number;
  /** bank ids served in the user's last few interviews (soft-penalized) */
  recentBankIds: string[];
  /** projects/companies already used as story anchors in this interview */
  anchorsUsed: string[];
  resumeSet: ResumeSetEntry[];
  selections: SelectionLog[];
  /** generated_items rows generated for this interview (ready until served; leftovers stay in the pool) */
  reserved: string[];
  /** practice sessions only */
  practice?: PracticeState;
  /** when the candidate pressed Begin (the clock's effective start); null/absent before that */
  begunAt?: string | null;
}

/** The interview's role preset (old rows without role_id fall back to matching the free-text role). */
export function roleOf(interview: Pick<Interview, "roleId" | "targetRole">): RoleId {
  return interview.roleId ?? matchRolePreset(interview.targetRole);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Read (and default) the engine state from an interview row. */
export function readEngineState(row: Interview): EngineState {
  const raw = isRecord(row.engineState) ? row.engineState.engine : undefined;
  const s = isRecord(raw) ? raw : {};
  const slots = Array.isArray(s.slots)
    ? (s.slots as SlotSpec[])
    : row.plan.map<SlotSpec>((kind) => ({ kind, section: kind === "mcq" ? "cs" : kind }));
  return {
    v: 1,
    seed: typeof s.seed === "number" ? s.seed : 0x5eed,
    slots,
    priorMean: typeof s.priorMean === "number" ? s.priorMean : 0,
    recentBankIds: Array.isArray(s.recentBankIds) ? (s.recentBankIds as string[]) : [],
    anchorsUsed: Array.isArray(s.anchorsUsed) ? (s.anchorsUsed as string[]) : [],
    resumeSet: Array.isArray(s.resumeSet) ? (s.resumeSet as ResumeSetEntry[]) : [],
    selections: Array.isArray(s.selections) ? (s.selections as SelectionLog[]) : [],
    reserved: Array.isArray(s.reserved) ? (s.reserved as string[]) : [],
    practice: isRecord(s.practice)
      ? { mixSince: typeof s.practice.mixSince === "number" ? s.practice.mixSince : 0 }
      : row.mode === "practice"
        ? { mixSince: 0 }
        : undefined,
    begunAt: typeof s.begunAt === "string" ? s.begunAt : null,
  };
}

/** Wrap engine state for a fresh interview row. */
export function engineStateColumn(state: EngineState): Record<string, unknown> {
  return { engine: state };
}

/**
 * Synchronous read-modify-write of the engine namespace (atomic within this process because
 * better-sqlite3 is synchronous and nothing awaits in between). Other keys are preserved.
 * Optionally also updates `plan` so it stays aligned with `slots`.
 */
export function patchEngineState(interviewId: string, fn: (s: EngineState) => EngineState): EngineState {
  const row = db.select().from(schema.interviews).where(eq(schema.interviews.id, interviewId)).get();
  if (!row) throw new Error(`interview ${interviewId} not found`);
  const next = fn(readEngineState(row));
  const rawState = isRecord(row.engineState) ? row.engineState : {};
  db.update(schema.interviews)
    .set({ engineState: { ...rawState, engine: next }, plan: next.slots.map((sl) => sl.kind) })
    .where(eq(schema.interviews.id, interviewId))
    .run();
  return next;
}
