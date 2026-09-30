import "server-only";
import type {
  CodingEvaluation,
  CodingProblem,
  ComplexityClass,
  ComplexityEstimate,
  Language,
  RunResult,
} from "@/lib/types";
import { complexityRank, estimateComplexityDetailed, parseComplexity } from "./complexity";
import { analyzeStatic } from "./static";
import { runTests } from "./tests";

/** Only benchmark solutions that are mostly correct — timing a wrong program says little. */
const COMPLEXITY_MIN_PASS_RATE = 0.8;

/**
 * 0..1 efficiency. Measured vs optimal class by rank: same or better 1.0, one class worse 0.6,
 * two 0.3, more 0.1. No usable estimate: 0.7 when every test passed, else 0.4. Nothing passed: 0.
 * `floor` (the class of merely reading the input) lifts both sides, so e.g. an "O(log n)" optimum on
 * an array input is compared as O(n). Any timed-out test caps the score at 0.6.
 */
export function scoreEfficiency(args: {
  run: RunResult;
  measured: ComplexityClass | null;
  optimal: ComplexityClass;
  floor?: ComplexityClass | null;
}): number {
  const { run, measured, optimal, floor } = args;
  if (run.passed === 0) return 0;
  let score: number;
  if (!measured || measured === "unknown" || optimal === "unknown") {
    score = run.passed === run.total ? 0.7 : 0.4;
  } else {
    const floorRank = floor && floor !== "unknown" ? complexityRank(floor) : 0;
    const gap = Math.max(complexityRank(measured), floorRank) - Math.max(complexityRank(optimal), floorRank);
    score = gap <= 0 ? 1 : gap === 1 ? 0.6 : gap === 2 ? 0.3 : 0.1;
  }
  return run.tests.some((t) => t.status === "timeout") ? Math.min(score, 0.6) : score;
}

/** Full submission evaluation: all tests (incl. hidden) + complexity + static analysis + scores. */
export async function evaluateCoding(
  problem: CodingProblem,
  language: Language,
  code: string,
): Promise<CodingEvaluation> {
  const staticAnalysis = analyzeStatic(language, code);
  const run = await runTests({ language, code, tests: problem.tests, timeLimitMs: problem.timeLimitMs, checker: problem.checker });
  const correctness = run.total > 0 ? run.passed / run.total : 0;

  let complexity: ComplexityEstimate | null = null;
  let floor: ComplexityClass | null = null;
  const ran = run.status !== "compile_error" && run.status !== "internal_error";
  if (ran && problem.scaling && correctness >= COMPLEXITY_MIN_PASS_RATE) {
    const detailed = await estimateComplexityDetailed({ language, code, scaling: problem.scaling });
    complexity = detailed.estimate;
    floor = detailed.inputClass;
  }

  return {
    kind: "coding",
    language,
    run,
    complexity,
    static: staticAnalysis,
    correctness: Math.round(correctness * 1000) / 1000,
    efficiency: scoreEfficiency({
      run,
      measured: complexity?.estimated ?? null,
      optimal: parseComplexity(problem.optimal.time),
      floor,
    }),
    optimalComplexity: problem.optimal.time,
  };
}
