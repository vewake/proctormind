import "server-only";
import type {
  BankItem,
  CodingProblem,
  ConceptualQuestion,
  Difficulty,
  ItemKind,
  McqCategory,
  McqInstance,
  McqQuestion,
} from "@/lib/types";
import { codingProblems as coding } from "./coding";
import { mcqQuestions as mcq } from "./mcq";
import { conceptualQuestions as conceptual } from "./conceptual";
import { seededRng as rng } from "./rng";

// Question bank — content lives in ./coding, ./mcq and ./conceptual. Signatures here are the contract.

export const codingProblems: CodingProblem[] = coding;
export const mcqQuestions: McqQuestion[] = mcq;
export const conceptualQuestions: ConceptualQuestion[] = conceptual;

const ALL: BankItem[] = [...codingProblems, ...mcqQuestions, ...conceptualQuestions];
const BY_ID = new Map<string, BankItem>(ALL.map((b) => [b.id, b]));

export function allBankItems(): BankItem[] {
  return [...ALL];
}

export function getBankItem(id: string): BankItem | undefined {
  return BY_ID.get(id);
}

/** Deterministic PRNG (mulberry32) — same seed, same instance. */
export function seededRng(seed: number): () => number {
  return rng(seed);
}

/** Materialize a static or parameterized MCQ. */
export function instantiateMcq(q: McqQuestion, seed: number): McqInstance {
  if (q.generate) return q.generate(seededRng(seed));
  if (q.static) return q.static;
  throw new Error(`mcq ${q.id} has neither static nor generate`);
}

export interface BankStats {
  total: number;
  byKind: Record<ItemKind, number>;
  byDifficulty: Record<ItemKind, Record<Difficulty, number>>;
  mcqByCategory: Record<McqCategory, number>;
  mcqParameterized: number;
  byTag: Record<string, number>;
}

/** Counts by kind / difficulty / MCQ category / tag — for sanity checks and admin views. */
export function bankStats(): BankStats {
  const emptyDiff = (): Record<Difficulty, number> => ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  const stats: BankStats = {
    total: ALL.length,
    byKind: { coding: 0, mcq: 0, conceptual: 0 },
    byDifficulty: { coding: emptyDiff(), mcq: emptyDiff(), conceptual: emptyDiff() },
    mcqByCategory: {
      quantitative: 0,
      logical: 0,
      verbal: 0,
      dbms: 0,
      os: 0,
      networks: 0,
      oop: 0,
      dsa: 0,
      web: 0,
      ml: 0,
      statistics: 0,
      system_design: 0,
      devops: 0,
    },
    mcqParameterized: 0,
    byTag: {},
  };
  for (const item of ALL) {
    stats.byKind[item.kind]++;
    stats.byDifficulty[item.kind][item.difficulty]++;
    if (item.kind === "mcq") {
      stats.mcqByCategory[item.category]++;
      if (item.generate) stats.mcqParameterized++;
    }
    for (const t of item.tags) stats.byTag[t] = (stats.byTag[t] ?? 0) + 1;
  }
  stats.byTag = Object.fromEntries(Object.entries(stats.byTag).sort((a, b) => b[1] - a[1]));
  return stats;
}
