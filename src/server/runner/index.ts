import "server-only";
import type { CodingProblem, ComplexityEstimate, Language, RunResult } from "@/lib/types";
import { estimateComplexityDetailed } from "./complexity";

// Code execution engine. Contract (used by the engine): getRunnerMode, runTests, runCustom,
// estimateComplexity, analyzeStatic, evaluateCoding, toPublicRunResult. Everything else is additive.
//
// Every execution goes through docker/runner/harness.mjs — inside the hardened Docker sandbox, or as
// a plain child process in local (unsandboxed, dev-only) mode — at most 2 at a time.

export { getRunnerMode, getRunnerStatus, type RunnerMode, type RunnerStatus } from "./mode";
export { runTests, runCustom, runBatch, type BatchRunResult, type CustomRunResult } from "./tests";
export { analyzeStatic } from "./static";
export { evaluateCoding, scoreEfficiency } from "./evaluate";
export { classifyComplexity, complexityRank, materializeScaling, parseComplexity } from "./complexity";
export { effectiveTimeLimit } from "./limits";
export { floatOutputsMatch, normalizeOutput, outputsMatch } from "./compare";

/** Empirical time complexity from runtime at growing input sizes (one sandbox run, ~10 s max). */
export async function estimateComplexity(opts: {
  language: Language;
  code: string;
  scaling: NonNullable<CodingProblem["scaling"]>;
}): Promise<ComplexityEstimate> {
  return (await estimateComplexityDetailed(opts)).estimate;
}

/** Strip hidden-test input/expected/actual (and stderr, which can echo input) before sending to the browser. */
export function toPublicRunResult(r: RunResult): RunResult {
  return {
    ...r,
    tests: r.tests.map((t) =>
      t.hidden ? { index: t.index, hidden: true, status: t.status, timeMs: t.timeMs } : t,
    ),
  };
}
