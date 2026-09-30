import "server-only";
import type { CodingProblem, ComplexityClass, ComplexityEstimate, Language } from "@/lib/types";
import { executeJob } from "./exec";
import { COMPILE_TIMEOUT_MS, MB } from "./limits";
import type { BenchSize, HarnessBench } from "./protocol";
import { runBatch } from "./tests";

type Scaling = NonNullable<CodingProblem["scaling"]>;

/** Ordered from best to worst; index = rank. */
export const COMPLEXITY_ORDER: readonly ComplexityClass[] = [
  "O(1)",
  "O(log n)",
  "O(n)",
  "O(n log n)",
  "O(n^2)",
  "O(n^3)",
  "O(2^n)",
];

/** -1 for "unknown". */
export function complexityRank(c: ComplexityClass): number {
  return COMPLEXITY_ORDER.indexOf(c);
}

const BENCH = {
  /** per-size wall cap */
  capMs: 3000,
  /** whole benchmark (inside the sandbox, excluding compile and container start) */
  budgetMs: 10_000,
  tinyCapMs: 3000,
  /** sizes faster than this are repeated (best of 2, or of 3 when < 1/4 of it) */
  repeatBelowMs: 400,
  /** keep adding extra (larger than the problem's) sizes until the work exceeds this */
  targetWorkMs: 300,
  maxSizes: 12,
  extraFactors: [2, 4, 8, 16, 32, 64],
  maxInputBytes: 8 * MB,
  maxTotalBytes: 48 * MB,
} as const;

// ───────────────────────────── classification (pure) ─────────────────────────────

export interface BenchObservation {
  /** best runtime (ms) of the program on a trivial input — startup cost; null when unknown */
  baselineMs: number | null;
  /** completed sizes: best-of-repeats wall time in ms, startup included */
  points: { n: number; ms: number }[];
  /** the size that hit its cap (the benchmark stops there) */
  timeout: { n: number; capMs: number } | null;
  /** log-log slope of input bytes vs n (≈1 when the input grows linearly); null when unknown */
  inputGrowth: number | null;
}

interface WorkPoint {
  n: number;
  /** runtime minus startup baseline */
  w: number;
  /** weight: points near the noise floor count less */
  u: number;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** Weighted least squares y = a + b·x; returns slope and weighted RMS residual. */
function weightedLine(xs: number[], ys: number[], us: number[]): { slope: number; resid: number } {
  const su = us.reduce((a, b) => a + b, 0);
  const mx = xs.reduce((a, x, i) => a + us[i] * x, 0) / su;
  const my = ys.reduce((a, y, i) => a + us[i] * y, 0) / su;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxx += us[i] * (xs[i] - mx) ** 2;
    sxy += us[i] * (xs[i] - mx) * (ys[i] - my);
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  let r = 0;
  for (let i = 0; i < xs.length; i++) r += us[i] * (ys[i] - (my + slope * (xs[i] - mx))) ** 2;
  return { slope, resid: Math.sqrt(r / su) };
}

/** Relative RMS error of the best one-parameter fit w ≈ c·f(n). */
function relativeResidual(pts: WorkPoint[], f: (n: number) => number): number {
  let a = 0;
  let b = 0;
  for (const p of pts) {
    const r = f(p.n) / p.w;
    a += p.u * r;
    b += p.u * r * r;
  }
  if (b === 0) return Infinity;
  const c = a / b;
  let s = 0;
  let su = 0;
  for (const p of pts) {
    s += p.u * (1 - (c * f(p.n)) / p.w) ** 2;
    su += p.u;
  }
  return Math.sqrt(s / su);
}

const log2 = (n: number) => Math.log2(Math.max(n, 2));

function classifyFromSlope(pts: WorkPoint[], slope: number, powerResid: number): ComplexityClass {
  if (slope >= 3.5) {
    // Exponential growth is a straight line in (n, log t); polynomial growth in (log n, log t).
    const expo = weightedLine(
      pts.map((p) => p.n),
      pts.map((p) => Math.log(p.w)),
      pts.map((p) => p.u),
    );
    return slope >= 4.5 || (pts.length >= 3 && expo.resid < powerResid) ? "O(2^n)" : "O(n^3)";
  }
  if (slope >= 2.5) return "O(n^3)";
  if (slope >= 1.5) return "O(n^2)";
  if (slope >= 0.75) {
    if (slope >= 1.3) return "O(n log n)";
    // Over [a, b], n·log n looks like a power law with exponent 1 + ln(ln b / ln a) / ln(b / a)
    // (≈1.08–1.14), so the two differ by less than typical timing noise. Only call it n·log n when
    // the slope clearly exceeds 1.1 AND the n·log n fit beats the linear one; ties go to O(n) because
    // a false "n log n" would unfairly penalize a linear solution.
    const lo = Math.max(pts[0].n, 2);
    const hi = pts[pts.length - 1].n;
    const nlognSlope = 1 + Math.log(Math.log(hi) / Math.log(lo)) / Math.log(hi / lo);
    const linear = relativeResidual(pts, (n) => n);
    const nlogn = relativeResidual(pts, (n) => n * log2(n));
    const clearlySuperlinear = slope >= Math.max(1.1, 1 + 0.8 * (nlognSlope - 1));
    return pts.length >= 3 && clearlySuperlinear && nlogn < 0.75 * linear ? "O(n log n)" : "O(n)";
  }
  if (slope >= 0.35) {
    return relativeResidual(pts, log2) < relativeResidual(pts, (n) => n) ? "O(log n)" : "O(n)";
  }
  return slope >= 0.15 && relativeResidual(pts, log2) < 0.7 * relativeResidual(pts, () => 1) ? "O(log n)" : "O(1)";
}

/** Lower-bound class implied by a local slope (only the superlinear classes matter here). */
function superlinearClass(slope: number): ComplexityClass | null {
  if (slope >= 2.5) return "O(n^3)";
  if (slope >= 1.5) return "O(n^2)";
  return null;
}

function inputClass(growth: number | null): ComplexityClass | null {
  if (growth === null) return null;
  if (growth < 0.5) return "O(1)";
  if (growth < 1.5) return "O(n)";
  if (growth < 2.5) return "O(n^2)";
  return "O(n^3)";
}

/**
 * Classify runtime growth. Work = runtime − startup baseline; points within the timing noise floor
 * carry no information. The slope of log(work) vs log(n) picks the polynomial degree, fit residuals
 * separate O(n) from O(n log n) and polynomial from exponential. A timeout far above what the fitted
 * growth predicts raises the class (e.g. linear extrapolation says 300 ms but 3 s was not enough →
 * at least quadratic). Nothing can be faster than reading its input, so the input's own growth is a
 * floor.
 */
export function classifyComplexity(obs: BenchObservation): ComplexityEstimate {
  const points = obs.points
    .filter((p) => p.n > 0 && Number.isFinite(p.ms))
    .sort((a, b) => a.n - b.n);
  const samples = points.map((p) => ({ n: p.n, ms: Math.round(p.ms * 10) / 10 }));
  if (points.length === 0) return { estimated: "unknown", slope: null, samples };

  const base = obs.baselineMs ?? 0;
  const sigma = 1.5 + 0.05 * base; // timing noise grows with process startup cost (JVM ≫ C++)
  const floor = 3 * sigma;
  const work: WorkPoint[] = points.map((p) => {
    const w = p.ms - base;
    return { n: p.n, w, u: Math.max(w, 0) / (Math.max(w, 0) + sigma) };
  });
  const signal = work.filter((p) => p.w >= floor);

  let estimated: ComplexityClass = "O(1)";
  let slope: number | null = null;

  // Asymptotics live in the tail: small sizes are dominated by warm-up (JIT, caches, I/O setup), so
  // fit only the points within ~1.3 decades of the largest work (and at least the top three).
  const maxWork = Math.max(0, ...signal.map((p) => p.w));
  let tail = signal.filter((p) => p.w >= maxWork / 20);
  if (tail.length < 3) tail = signal.slice(-3);

  // a fit needs spread: in n (polynomial sizes) or in work (exponential problems use close sizes)
  const spread =
    tail.length >= 2 &&
    (tail[tail.length - 1].n / tail[0].n >= 1.5 || tail[tail.length - 1].w / tail[0].w >= 4);
  if (spread) {
    const fit = weightedLine(
      tail.map((p) => Math.log(p.n)),
      tail.map((p) => Math.log(p.w)),
      tail.map((p) => p.u),
    );
    slope = fit.slope;
    estimated = classifyFromSlope(tail, fit.slope, fit.resid);
  } else if (signal.length >= 1) {
    // Only the top point is clearly above the noise floor: the previous one bounds the slope from below.
    const top = signal[signal.length - 1];
    const prev = work.filter((p) => p.n < top.n).pop();
    if (prev) {
      const lower = Math.log(top.w / Math.max(prev.w, floor)) / Math.log(top.n / prev.n);
      const cls = superlinearClass(lower);
      if (cls) {
        estimated = cls;
        slope = lower;
      }
    }
  }

  if (obs.timeout) {
    const last = work[work.length - 1];
    if (obs.timeout.n > last.n) {
      const lastWork = Math.max(last.w, floor);
      const ratio = obs.timeout.n / last.n;
      const needed = obs.timeout.capMs - base;
      const predicted = lastWork * ratio ** Math.max(1, slope ?? 1);
      if (needed > 3 * predicted) {
        // A single timeout proves "much faster growth than fitted", not the exact degree: cap at n².
        const lower = Math.min(Math.log(needed / lastWork) / Math.log(ratio), 2);
        const cls = superlinearClass(lower);
        if (cls && complexityRank(cls) > complexityRank(estimated)) {
          estimated = cls;
          slope = Math.max(slope ?? 0, lower);
        }
      }
    }
  }

  const floorClass = inputClass(obs.inputGrowth);
  if (floorClass && complexityRank(estimated) < complexityRank(floorClass)) estimated = floorClass;

  return { estimated, slope: slope === null ? null : round2(slope), samples };
}

// ───────────────────────────── parsing the bank's "optimal" strings ─────────────────────────────

const WORD_CLASSES: [RegExp, ComplexityClass][] = [
  [/exponential/, "O(2^n)"],
  [/cubic/, "O(n^3)"],
  [/quadratic/, "O(n^2)"],
  [/linearithmic|n\s*log\s*n/, "O(n log n)"],
  [/logarithmic/, "O(log n)"],
  [/linear/, "O(n)"],
  [/constant/, "O(1)"],
];

/** Identifier-like words that stand for a single size variable. */
const SIZE_WORDS = new Set(["len", "length", "size", "sum", "max", "min", "num", "count", "cnt", "nodes", "edges", "words", "chars", "queries"]);

/** Contents of the first balanced "O(...)" group, e.g. "n log n" from "O(n log n) time, O(1) space". */
function firstBigOArgument(s: string): string | null {
  const m = /(?:^|[^a-z])[oθ]\s*\(/.exec(s);
  if (!m) return null;
  const start = m.index + m[0].length;
  let depth = 1;
  for (let i = start; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return s.slice(start, i);
  }
  return s.slice(start);
}

/**
 * Parse strings like "O(n log n)", "O(n + m)", "O(V + E)", "O(n²)", "O(n*m)", "O(E log V)", "O(2^n)",
 * "O(1) per query" into a ComplexityClass. Multiple variables multiply into the degree (n·m → n²).
 */
export function parseComplexity(raw: string): ComplexityClass {
  const lower = raw.toLowerCase();
  const inside = firstBigOArgument(lower);
  if (inside === null) {
    for (const [re, cls] of WORD_CLASSES) if (re.test(lower)) return cls;
    return "unknown";
  }
  let s = inside
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\*\*/g, "^")
    .replace(/[·×⋅]/g, "*")
    .replace(/\blg\b|\bln\b/g, "log");
  if (/(\d|[a-z)])\s*\^\s*\(?\s*[a-z]/.test(s) || /[a-z]\s*!/.test(s) || /\bexp\b/.test(s)) return "O(2^n)";
  s = s.replace(/log/g, " log ").replace(/sqrt/g, " sqrt ");

  let best: { degree: number; log: boolean } | null = null;
  for (const term of s.split("+")) {
    let degree = 0;
    let log = false;
    let t = term.replace(/\blog\s*(?:\^\s*\d+)?\s*\(?\s*[a-z]+\s*\)?/g, () => {
      log = true;
      return " ";
    });
    t = t.replace(/\bsqrt\s*\(?\s*[a-z]+\s*\)?/g, () => {
      degree += 0.5;
      return " ";
    });
    for (const m of t.matchAll(/([a-z]+)\s*(?:\^\s*(\d+(?:\.\d+)?))?/g)) {
      const exp = m[2] ? parseFloat(m[2]) : 1;
      // "nm" / "nk" are products of single-letter variables; known words count once
      const vars = SIZE_WORDS.has(m[1]) ? 1 : m[1].length;
      degree += vars * exp;
    }
    if (!best || degree > best.degree || (degree === best.degree && log && !best.log)) best = { degree, log };
  }
  if (!best) return "unknown";
  const { degree, log } = best;
  if (degree >= 2.5) return "O(n^3)";
  if (degree >= 1.5) return "O(n^2)";
  if (degree >= 1) return log ? "O(n log n)" : "O(n)";
  if (degree > 0) return "O(n)";
  return log ? "O(log n)" : "O(1)";
}

// ───────────────────────────── running the benchmark ─────────────────────────────

function safeGenerate(generate: (n: number) => string, n: number): string | null {
  try {
    const s = generate(n);
    return typeof s === "string" ? s : null;
  } catch {
    return null;
  }
}

interface PreparedBench {
  sizes: BenchSize[];
  tiny: string | null;
  inputGrowth: number | null;
}

function prepareBench(scaling: Scaling): PreparedBench {
  const ns = [...new Set(scaling.sizes.filter((n) => Number.isFinite(n) && n >= 1).map((n) => Math.floor(n)))]
    .sort((a, b) => a - b)
    .slice(0, BENCH.maxSizes);
  const sizes: BenchSize[] = [];
  const bytes: { n: number; b: number }[] = [];
  let total = 0;
  const add = (n: number, extra: boolean): boolean => {
    const input = safeGenerate(scaling.generate, n);
    if (input === null) return !extra; // a broken base size is skipped; a broken extra ends the extras
    const b = Buffer.byteLength(input, "utf8");
    if (b > BENCH.maxInputBytes || total + b > BENCH.maxTotalBytes) return false;
    total += b;
    sizes.push({ n, input, extra });
    if (!extra) bytes.push({ n, b: Math.max(b, 1) });
    return true;
  };
  for (const n of ns) if (!add(n, false)) break;
  const last = bytes[bytes.length - 1];
  if (last) {
    for (const f of BENCH.extraFactors) {
      // don't build a huge string just to throw it away: assume at least linear growth
      if (last.b * f > BENCH.maxInputBytes || total + last.b * f > BENCH.maxTotalBytes) break;
      if (!add(last.n * f, true)) break;
    }
  }

  let inputGrowth: number | null = null;
  if (bytes.length >= 2 && bytes[bytes.length - 1].n > bytes[0].n) {
    inputGrowth = weightedLine(
      bytes.map((p) => Math.log(p.n)),
      bytes.map((p) => Math.log(p.b)),
      bytes.map(() => 1),
    ).slope;
  }
  return { sizes, tiny: safeGenerate(scaling.generate, 1), inputGrowth };
}

/** Best of the repeats: interference (other processes, CPU throttling) only ever adds time. */
function fastest(xs: number[]): number | null {
  return xs.length ? Math.min(...xs) : null;
}

export function observationFromBench(bench: HarnessBench, inputGrowth: number | null): BenchObservation {
  const points: { n: number; ms: number }[] = [];
  let timeout: BenchObservation["timeout"] = null;
  for (const p of bench.points) {
    const m = fastest(p.times);
    if (p.status === "ok" && m !== null) points.push({ n: p.n, ms: m });
    else if (p.status === "timeout") timeout = { n: p.n, capMs: p.capMs };
  }
  return { baselineMs: fastest(bench.baseline.times), points, timeout, inputGrowth };
}

export interface DetailedComplexity {
  estimate: ComplexityEstimate;
  /** lower bound implied by the input size itself (reading the input), when known */
  inputClass: ComplexityClass | null;
  observation: BenchObservation | null;
  sandbox: "docker" | "local";
  error: string | null;
}

const UNKNOWN: ComplexityEstimate = { estimated: "unknown", slope: null, samples: [] };

/** Benchmark at growing sizes in one sandbox run, then classify. Never throws. */
export async function estimateComplexityDetailed(opts: {
  language: Language;
  code: string;
  scaling: Scaling;
}): Promise<DetailedComplexity> {
  const prepared = prepareBench(opts.scaling);
  const floor = inputClass(prepared.inputGrowth);
  if (prepared.sizes.length === 0) {
    return { estimate: UNKNOWN, inputClass: floor, observation: null, sandbox: "local", error: "no usable input sizes" };
  }
  const outcome = await executeJob({
    language: opts.language,
    code: opts.code,
    compileTimeoutMs: COMPILE_TIMEOUT_MS,
    task: {
      type: "bench",
      tiny: prepared.tiny,
      tinyCapMs: BENCH.tinyCapMs,
      sizes: prepared.sizes,
      capMs: BENCH.capMs,
      budgetMs: BENCH.budgetMs,
      repeatBelowMs: BENCH.repeatBelowMs,
      targetWorkMs: BENCH.targetWorkMs,
    },
  });
  const bench = outcome.result?.compile?.ok ? outcome.result.bench : null;
  if (!bench) {
    const error = outcome.error ?? (outcome.result?.compile?.ok === false ? "compilation failed" : "no benchmark data");
    return { estimate: UNKNOWN, inputClass: floor, observation: null, sandbox: outcome.sandbox, error };
  }
  const observation = observationFromBench(bench, prepared.inputGrowth);
  return {
    estimate: classifyComplexity(observation),
    inputClass: floor,
    observation,
    sandbox: outcome.sandbox,
    error: null,
  };
}

/**
 * Turn a Python input generator (reads n, prints one input of size n — see StoredCodingProblem) into a
 * `scaling` object by generating every size (plus the extras the benchmark may use) in one sandbox run.
 */
export async function materializeScaling(generator: { sizes: number[]; python: string }): Promise<Scaling | null> {
  const sizes = [...new Set(generator.sizes.filter((n) => Number.isFinite(n) && n >= 1).map((n) => Math.floor(n)))]
    .sort((a, b) => a - b)
    .slice(0, BENCH.maxSizes);
  if (sizes.length < 2) return null;
  const largest = sizes[sizes.length - 1];
  const all = [...new Set([1, ...sizes, ...BENCH.extraFactors.map((f) => largest * f)])];
  const batch = await runBatch({
    language: "python",
    code: generator.python,
    inputs: all.map((n) => `${n}\n`),
    timeLimitMs: 2000,
    maxOutputBytes: BENCH.maxInputBytes,
  });
  if (batch.status !== "ok") return null;
  const generated = new Map<number, string>();
  all.forEach((n, i) => {
    const r = batch.results[i];
    if (r?.status === "ok" && !r.truncated && r.stdout.trim()) generated.set(n, r.stdout);
  });
  const usable = sizes.filter((n) => generated.has(n));
  if (usable.length < 2) return null;
  return {
    sizes: usable,
    generate: (n) => {
      const input = generated.get(n);
      if (input === undefined) throw new Error(`no generated input for n=${n}`);
      return input;
    },
  };
}
