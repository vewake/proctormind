import "server-only";
import type { Difficulty, ExperienceLevel, ItemKind } from "@/lib/types";
import { clamp } from "./util";

/**
 * Two-parameter logistic IRT.
 *   P(correct | θ) = 1 / (1 + e^{-a(θ - b)})
 * with b derived from the 1..5 bank difficulty and a fixed discrimination per item kind.
 * Partial credit s ∈ [0,1] enters the likelihood as a fractional Bernoulli: p^s · (1-p)^(1-s).
 * θ is estimated by EAP over a grid with a normal prior.
 */

export const DISCRIMINATION: Record<ItemKind, number> = {
  coding: 1.5,
  conceptual: 1.2,
  mcq: 1.0,
};

/** Starting prior mean by experience level (prior sd is 1). */
export const PRIOR_MEAN: Record<ExperienceLevel, number> = {
  student: -0.3,
  new_grad: 0,
  junior: 0.2,
  mid: 0.5,
  senior: 0.8,
};

export const THETA_MIN = -4;
export const THETA_MAX = 4;
export const THETA_STEP = 0.05;

const GRID: number[] = (() => {
  const g: number[] = [];
  const n = Math.round((THETA_MAX - THETA_MIN) / THETA_STEP);
  for (let i = 0; i <= n; i++) g.push(THETA_MIN + i * THETA_STEP);
  return g;
})();

export function difficultyToB(difficulty: number): number {
  return (difficulty - 3) * 0.9;
}

/** Inverse of `difficultyToB`, rounded to the nearest bank difficulty. */
export function thetaToDifficulty(theta: number): Difficulty {
  return clamp(Math.round(theta / 0.9 + 3), 1, 5) as Difficulty;
}

export function itemParams(kind: ItemKind, difficulty: number): { a: number; b: number } {
  return { a: DISCRIMINATION[kind], b: difficultyToB(difficulty) };
}

export function pCorrect(theta: number, a: number, b: number): number {
  return 1 / (1 + Math.exp(-a * (theta - b)));
}

/** Fisher information of a 2PL item at θ: a² · p · (1 − p). Peaks at θ = b with value a²/4. */
export function fisherInformation(theta: number, a: number, b: number): number {
  const p = pCorrect(theta, a, b);
  return a * a * p * (1 - p);
}

/** log(1 + e^z) without overflow. */
function softplus(z: number): number {
  return z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z));
}

export interface IrtResponse {
  a: number;
  b: number;
  /** 0..1 item score (partial credit allowed) */
  score: number;
}

export interface IrtEstimate {
  theta: number;
  /** posterior standard deviation */
  se: number;
}

/** Log-likelihood of one (possibly partial-credit) response at θ. */
export function logLikelihood(theta: number, r: IrtResponse): number {
  const x = r.a * (theta - r.b);
  const s = clamp(r.score, 0, 1);
  // log p = -softplus(-x), log(1-p) = -softplus(x)
  return -s * softplus(-x) - (1 - s) * softplus(x);
}

/** Expected a posteriori θ over the grid with a N(priorMean, priorSd²) prior. */
export function estimateTheta(responses: IrtResponse[], priorMean = 0, priorSd = 1): IrtEstimate {
  const logPost = GRID.map((t) => {
    const z = (t - priorMean) / priorSd;
    let lp = -0.5 * z * z;
    for (const r of responses) lp += logLikelihood(t, r);
    return lp;
  });
  const max = Math.max(...logPost);
  let wSum = 0;
  let mean = 0;
  const w = logPost.map((lp) => Math.exp(lp - max));
  for (let i = 0; i < GRID.length; i++) {
    wSum += w[i];
    mean += w[i] * GRID[i];
  }
  mean /= wSum;
  let variance = 0;
  for (let i = 0; i < GRID.length; i++) variance += w[i] * (GRID[i] - mean) ** 2;
  variance /= wSum;
  return { theta: mean, se: Math.sqrt(variance) };
}
