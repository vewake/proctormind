import "server-only";
import { allBankItems } from "@/server/bank";
import type { BankItem, ItemKind, McqCategory } from "@/lib/types";
import { fisherInformation, itemParams } from "./irt";
import { similarity, type BankIndex, type CandidateProfile } from "./similarity";
import type { SlotSection } from "./state";
import { APTITUDE_CATEGORIES, CS_CATEGORIES } from "./vocab";
import { unitHash } from "./util";

/**
 * Adaptive item selection from the curated bank.
 *   score = w.info · (Fisher information at θ, normalized by the best candidate)
 *         + w.sim  · (IDF-weighted resume similarity)
 *         + w.jitter · (deterministic per-interview jitter)
 *         − recentPenalty (items served in the user's last few interviews)
 */

export interface SelectionWeights {
  info: number;
  sim: number;
  jitter: number;
}

export const DEFAULT_WEIGHTS: SelectionWeights = { info: 0.55, sim: 0.35, jitter: 0.1 };
/** Resume deep-dive fallback leans harder on resume similarity. */
export const RESUME_WEIGHTS: SelectionWeights = { info: 0.4, sim: 0.5, jitter: 0.1 };
export const RECENT_PENALTY = 0.25;

export interface ScoredCandidate {
  item: BankItem;
  info: number;
  normInfo: number;
  similarity: number;
  matched: string[];
  jitter: number;
  recent: boolean;
  score: number;
}

export interface SelectOptions {
  kind: ItemKind;
  category?: McqCategory;
  section: SlotSection;
  theta: number;
  cp: CandidateProfile;
  idx: BankIndex;
  usedIds: Set<string>;
  recentIds: Set<string>;
  seed: number;
  weights?: SelectionWeights;
  /** candidate pool override (tests) */
  items?: BankItem[];
}

/** Candidate pools from strict to relaxed: exact MCQ category → same section group → any item of the kind. */
function candidatePools(opts: SelectOptions, items: BankItem[]): BankItem[][] {
  const ofKind = items.filter((b) => b.kind === opts.kind && !opts.usedIds.has(b.id));
  if (opts.kind !== "mcq" || !opts.category) return [ofKind];
  const mcqs = ofKind.filter((b): b is Extract<BankItem, { kind: "mcq" }> => b.kind === "mcq");
  const group = APTITUDE_CATEGORIES.includes(opts.category) ? APTITUDE_CATEGORIES : CS_CATEGORIES;
  return [
    mcqs.filter((q) => q.category === opts.category),
    mcqs.filter((q) => group.includes(q.category)),
    mcqs,
  ];
}

/** All eligible candidates for a slot, best first. */
export function rankCandidates(opts: SelectOptions): ScoredCandidate[] {
  const items = opts.items ?? allBankItems();
  const pool = candidatePools(opts, items).find((p) => p.length > 0) ?? [];
  if (pool.length === 0) return [];
  const w = opts.weights ?? DEFAULT_WEIGHTS;
  const raw = pool.map((item) => {
    const { a, b } = itemParams(item.kind, item.difficulty);
    const vec = opts.idx.vectors.get(item.id);
    const sim = vec ? similarity(opts.cp, vec, opts.idx) : { score: 0, matched: [] };
    return {
      item,
      info: fisherInformation(opts.theta, a, b),
      similarity: sim.score,
      matched: sim.matched,
      jitter: unitHash(opts.seed, item.id),
      recent: opts.recentIds.has(item.id),
    };
  });
  const maxInfo = Math.max(...raw.map((r) => r.info)) || 1;
  return raw
    .map((r) => {
      const normInfo = r.info / maxInfo;
      const score = w.info * normInfo + w.sim * r.similarity + w.jitter * r.jitter - (r.recent ? RECENT_PENALTY : 0);
      return { ...r, normInfo, score };
    })
    .sort((a, b) => b.score - a.score);
}

export function selectBankItem(opts: SelectOptions): ScoredCandidate | null {
  return rankCandidates(opts)[0] ?? null;
}
