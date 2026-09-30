import type { CodingProblem, ComplexityClass, Difficulty, Language, TestCase } from "@/lib/types";
import type { Tag } from "@/lib/tags";
import { hashSeed, seededRng, type Rng } from "../rng";

/**
 * Authoring kit for coding problems.
 *
 * Every problem ships a TypeScript reference solution (stdin text → stdout text). Expected outputs of
 * all tests are COMPUTED from it (never hand-typed), lazily on first access of `problem.tests` and then
 * memoized, so importing the bank stays cheap even though some hidden tests are megabytes of input.
 */

export interface CodingSpec {
  id: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  tags: Tag[];
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string[];
  /** `output` is hand-written for display; scripts/bank/verify.ts asserts it equals the reference. */
  examples: { input: string; output: string; explanation?: string }[];
  starterCode: Record<Language, string>;
  optimal: { time: ComplexityClass; space: string; approach: string };
  followUps: string[];
  hints: string[];
  timeLimitMs: number;
  /** Reference solution: full stdin → stdout without trailing newline. */
  reference: (input: string) => string;
  /** Random valid stdin of "size" n (n ≥ 1). Used for random tests, large tests, scaling and brute-force cross-checks. */
  generate: (rng: Rng, n: number) => string;
  /** Hand-picked hidden edge cases (stdin). */
  edgeCases: string[];
  /** One seeded random hidden test per size. */
  randomSizes: number[];
  /** Large hidden tests near the constraint limits: a size for `generate`, or a custom generator. */
  large: (number | ((rng: Rng) => string))[];
  /** Input sizes for empirical complexity estimation; `generate` defaults to spec.generate. */
  scaling?: { sizes: number[]; generate?: (rng: Rng, n: number) => string };
}

/** Verification-only internals (reference + generator). Not re-exported from the bank index. */
export interface CodingInternals {
  id: string;
  reference: (input: string) => string;
  generate: (rng: Rng, n: number) => string;
  examples: CodingSpec["examples"];
}

const internals = new Map<string, CodingInternals>();

export function codingInternals(): CodingInternals[] {
  return [...internals.values()];
}

function withNewline(s: string): string {
  return s.endsWith("\n") ? s : `${s}\n`;
}

export function defineCoding(spec: CodingSpec): CodingProblem {
  const seed = hashSeed(spec.id);
  let cache: TestCase[] | null = null;

  const buildTests = (): TestCase[] => {
    const out: TestCase[] = [];
    const add = (raw: string, hidden: boolean) => {
      const input = withNewline(raw);
      out.push({ input, expected: spec.reference(input), hidden });
    };
    for (const ex of spec.examples) add(ex.input, false);
    for (const e of spec.edgeCases) add(e, true);
    spec.randomSizes.forEach((n, i) => add(spec.generate(seededRng(seed + 101 * (i + 1)), n), true));
    spec.large.forEach((l, i) => {
      const rng = seededRng(seed + 7919 * (i + 1));
      add(typeof l === "number" ? spec.generate(rng, l) : l(rng), true);
    });
    return out;
  };

  const scalingSpec = spec.scaling;
  const scalingGen = scalingSpec?.generate ?? spec.generate;

  const problem: CodingProblem = {
    id: spec.id,
    kind: "coding",
    title: spec.title,
    difficulty: spec.difficulty,
    topics: spec.topics,
    tags: spec.tags,
    statement: spec.statement.trim(),
    inputFormat: spec.inputFormat.trim(),
    outputFormat: spec.outputFormat.trim(),
    constraints: spec.constraints,
    examples: spec.examples,
    get tests(): TestCase[] {
      if (!cache) cache = buildTests();
      return cache;
    },
    starterCode: spec.starterCode,
    optimal: spec.optimal,
    ...(scalingSpec
      ? {
          scaling: {
            sizes: scalingSpec.sizes,
            generate: (n: number) => withNewline(scalingGen(seededRng((seed ^ Math.imul(n, 0x9e3779b1)) >>> 0), n)),
          },
        }
      : {}),
    followUps: spec.followUps,
    hints: spec.hints,
    timeLimitMs: spec.timeLimitMs,
  };

  internals.set(spec.id, {
    id: spec.id,
    reference: spec.reference,
    generate: spec.generate,
    examples: spec.examples,
  });
  return problem;
}

/** Whitespace tokenizer used by reference solutions (mirrors how candidates read stdin). */
export class Tokens {
  private i = 0;
  private constructor(private readonly t: string[]) {}

  static of(input: string): Tokens {
    return new Tokens(input.split(/\s+/).filter((s) => s.length > 0));
  }

  str(): string {
    const v = this.t[this.i++];
    if (v === undefined) throw new Error("unexpected end of input");
    return v;
  }

  int(): number {
    const s = this.str();
    const v = Number(s);
    if (!Number.isSafeInteger(v)) throw new Error(`expected an integer, got "${s}"`);
    return v;
  }

  ints(n: number): number[] {
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) out[i] = this.int();
    return out;
  }

  strs(n: number): string[] {
    const out = new Array<string>(n);
    for (let i = 0; i < n; i++) out[i] = this.str();
    return out;
  }
}

/** Minimal binary heap (used by several reference solutions). `less(a, b)` = a has higher priority. */
export class Heap<T> {
  private a: T[] = [];
  constructor(private readonly less: (x: T, y: T) => boolean) {}

  get size(): number {
    return this.a.length;
  }

  peek(): T | undefined {
    return this.a[0];
  }

  push(v: T): void {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }

  pop(): T | undefined {
    const a = this.a;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop() as T;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}
