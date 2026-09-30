import type { Difficulty, McqCategory, McqInstance, McqQuestion } from "@/lib/types";
import type { Tag } from "@/lib/tags";
import { hashSeed, seededRng, shuffled, type Rng } from "../rng";

interface McqBase {
  id: string;
  category: McqCategory;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  tags: Tag[];
}

/**
 * Build one instance: the correct option plus the first 3 distinct distractors (duplicates of the
 * correct answer or of each other are skipped), shuffled deterministically with `rng`.
 */
export function buildMcq(rng: Rng, prompt: string, correct: string, distractors: string[], explanation: string): McqInstance {
  const seen = new Set<string>([correct.trim()]);
  const picked: string[] = [];
  for (const d of distractors) {
    const k = d.trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    picked.push(d);
    if (picked.length === 3) break;
  }
  if (picked.length < 3) throw new Error(`mcq: not enough distinct distractors for "${prompt.slice(0, 60)}"`);
  const options = shuffled(rng, [correct, ...picked]);
  return { prompt, options, answerIndex: options.indexOf(correct), explanation };
}

/** Numeric distractors: the candidates first, then ±steps around the answer as fallbacks. */
export function numericDistractors(correct: number, candidates: number[], step = 1, allowNonPositive = false): number[] {
  const out: number[] = [];
  const push = (v: number) => {
    if (!Number.isFinite(v) || v === correct || out.includes(v)) return;
    if (!allowNonPositive && v <= 0) return;
    out.push(v);
  };
  for (const c of candidates) push(c);
  for (let k = 1; out.length < 6 && k < 50; k++) {
    push(correct + k * step);
    push(correct - k * step);
  }
  return out;
}

export function staticMcq(
  q: McqBase & { prompt: string; correct: string; distractors: [string, string, string, ...string[]]; explanation: string },
): McqQuestion {
  // Option order is fixed per id (hash-seeded), so answers are spread across A–D.
  const inst = buildMcq(seededRng(hashSeed(q.id)), q.prompt.trim(), q.correct, q.distractors, q.explanation.trim());
  return { id: q.id, kind: "mcq", category: q.category, title: q.title, difficulty: q.difficulty, topics: q.topics, tags: q.tags, static: inst };
}

export function generatedMcq(q: McqBase & { generate: (rng: Rng) => McqInstance }): McqQuestion {
  return { id: q.id, kind: "mcq", category: q.category, title: q.title, difficulty: q.difficulty, topics: q.topics, tags: q.tags, generate: q.generate };
}

/** 12345678 → "12,345,678" (locale-independent). */
export function fmtInt(n: number): string {
  const s = String(Math.abs(Math.round(n)));
  return (n < 0 ? "-" : "") + s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function rupees(n: number): string {
  return `Rs. ${fmtInt(n)}`;
}

/** Trim trailing zeros: 10.50 → "10.5", 8.00 → "8". */
export function fmtNum(n: number, maxDecimals = 2): string {
  return String(Number(n.toFixed(maxDecimals)));
}

export function fraction(num: number, den: number): string {
  const g = gcdInt(num, den);
  const [a, b] = [num / g, den / g];
  return b === 1 ? String(a) : `${a}/${b}`;
}

function gcdInt(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

export function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  let v = 1;
  for (let i = 1; i <= r; i++) v = (v * (n - r + i)) / i;
  return Math.round(v);
}

export function factorial(n: number): number {
  let v = 1;
  for (let i = 2; i <= n; i++) v *= i;
  return v;
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** plural(1, "day") → "1 day", plural(3, "day") → "3 days". */
export function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
