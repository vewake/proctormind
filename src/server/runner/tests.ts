import "server-only";
import {
  LANGUAGE_LABELS,
  type Language,
  type OutputChecker,
  type RunResult,
  type TestCase,
  type TestResult,
  type TestStatus,
} from "@/lib/types";
import { outputsMatch } from "./compare";
import { executeJob, type ExecOutcome } from "./exec";
import {
  COMPILE_TIMEOUT_MS,
  KB,
  MB,
  OUTPUT_KEEP_BYTES,
  OUTPUT_KILL_BYTES,
  TEST_BUDGET_MS,
  effectiveTimeLimit,
  truncateText,
} from "./limits";
import type { HarnessResult, HarnessRun } from "./protocol";

type CustomStatus = "ok" | "compile_error" | "runtime_error" | "timeout" | "internal_error";

export interface CustomRunResult {
  status: CustomStatus;
  stdout: string;
  stderr: string;
  compileOutput?: string;
  timeMs: number;
}

/** Keep enough stdout to compare against the expected output, and a little more to show the diff. */
function captureFor(expected: string): number {
  return Math.max(OUTPUT_KEEP_BYTES, 2 * Buffer.byteLength(expected, "utf8") + 4 * KB);
}

function testBudget(count: number, limitMs: number): number {
  return Math.max(limitMs, Math.min(count * limitMs, TEST_BUDGET_MS));
}

function appendNote(text: string, note: string | null | undefined): string {
  if (!note) return text;
  const t = text.trimEnd();
  return t ? `${t}\n\n${note}` : note;
}

/** Failure that happened before any test could run: runner down, compile error, missing toolchain. */
type Preflight =
  | { kind: "ok"; runs: HarnessRun[] }
  | { kind: "compile_error"; output: string }
  | { kind: "internal_error"; message: string };

function preflight(outcome: ExecOutcome, language: Language, expectedRuns: number): Preflight {
  const result: HarnessResult | null = outcome.result;
  if (!result?.compile) return { kind: "internal_error", message: outcome.error ?? "The runner returned no result." };
  if (!result.compile.ok) {
    if (result.compile.missing) {
      return {
        kind: "internal_error",
        message: `${LANGUAGE_LABELS[language]} is not available on this runner (missing ${result.compile.missing}).`,
      };
    }
    return { kind: "compile_error", output: truncateText(result.compile.output).text || "Compilation failed." };
  }
  const runs = result.runs ?? [];
  if (runs.length !== expectedRuns) {
    return { kind: "internal_error", message: `The runner returned ${runs.length} results for ${expectedRuns} inputs.` };
  }
  const spawnFailure = runs.find((r) => r.status === "spawn_error");
  if (spawnFailure) return { kind: "internal_error", message: spawnFailure.message ?? "Failed to start the program." };
  return { kind: "ok", runs };
}

function toTestResult(index: number, test: TestCase, run: HarnessRun, checker?: OutputChecker | null): TestResult {
  let status: TestStatus;
  let note = run.message;
  switch (run.status) {
    case "ok":
      if (run.stdoutTruncated) {
        status = "failed";
        note = "Output is much longer than expected (truncated).";
      } else {
        status = outputsMatch(run.stdout, test.expected, checker) ? "passed" : "failed";
      }
      break;
    case "timeout":
    case "skipped":
      status = "timeout";
      break;
    default:
      status = "error";
  }
  const actual = truncateText(run.stdout).text;
  const stderr = appendNote(truncateText(run.stderr).text, status === "passed" ? null : note);
  return {
    index,
    hidden: test.hidden,
    status,
    input: test.input,
    expected: test.expected,
    actual,
    ...(stderr ? { stderr } : {}),
    timeMs: run.timeMs,
  };
}

function overallStatus(tests: TestResult[]): RunResult["status"] {
  const first = tests.find((t) => t.status !== "passed");
  if (!first) return "ok";
  if (first.status === "failed") return "wrong_answer";
  if (first.status === "timeout") return "timeout";
  return "runtime_error";
}

/** Compile once, run every test case, compare stdout (exactly, or with the problem's float checker). */
export async function runTests(opts: {
  language: Language;
  code: string;
  tests: TestCase[];
  timeLimitMs?: number;
  /** CodingProblem.checker — default exact */
  checker?: OutputChecker | null;
}): Promise<RunResult> {
  const { language, code, tests } = opts;
  const limit = effectiveTimeLimit(language, opts.timeLimitMs);
  const outcome = await executeJob({
    language,
    code,
    compileTimeoutMs: COMPILE_TIMEOUT_MS,
    task: {
      type: "run",
      runs: tests.map((t) => ({ input: t.input, timeLimitMs: limit, captureBytes: captureFor(t.expected) })),
      budgetMs: testBudget(tests.length, limit),
      killBytes: OUTPUT_KILL_BYTES,
    },
  });
  const empty = { tests: [], passed: 0, total: tests.length, maxTimeMs: 0, sandbox: outcome.sandbox };
  const pre = preflight(outcome, language, tests.length);
  if (pre.kind === "compile_error") return { status: "compile_error", compileOutput: pre.output, ...empty };
  if (pre.kind === "internal_error") return { status: "internal_error", compileOutput: pre.message, ...empty };

  const results = tests.map((t, i) => toTestResult(i, t, pre.runs[i], opts.checker));
  return {
    status: overallStatus(results),
    tests: results,
    passed: results.filter((t) => t.status === "passed").length,
    total: tests.length,
    maxTimeMs: results.reduce((m, t) => Math.max(m, t.timeMs), 0),
    sandbox: outcome.sandbox,
  };
}

/** Run once with arbitrary stdin (the "custom input" console). */
export async function runCustom(opts: {
  language: Language;
  code: string;
  input: string;
  timeLimitMs?: number;
}): Promise<CustomRunResult> {
  const batch = await runBatch({
    language: opts.language,
    code: opts.code,
    inputs: [opts.input],
    timeLimitMs: opts.timeLimitMs,
    maxOutputBytes: OUTPUT_KEEP_BYTES,
  });
  if (batch.status !== "ok") {
    return {
      status: batch.status,
      stdout: "",
      stderr: batch.status === "internal_error" ? (batch.compileOutput ?? "") : "",
      ...(batch.status === "compile_error" ? { compileOutput: batch.compileOutput } : {}),
      timeMs: 0,
    };
  }
  const r = batch.results[0];
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.truncated ? appendNote(r.stderr, "Output truncated to the first 64 KB.") : r.stderr,
    timeMs: r.timeMs,
  };
}

export interface BatchRunResult {
  status: "ok" | "compile_error" | "internal_error";
  /** compiler output, or the reason for an internal error */
  compileOutput?: string;
  results: {
    status: Exclude<CustomStatus, "compile_error">;
    stdout: string;
    /** program stderr plus a note for errors/timeouts */
    stderr: string;
    /** stdout was longer than maxOutputBytes and was cut */
    truncated: boolean;
    timeMs: number;
  }[];
  sandbox: "docker" | "local";
}

/**
 * Run one program on many inputs in a single sandbox and return raw stdout — e.g. to compute expected
 * outputs from a reference solution, or to materialize generated inputs.
 */
export async function runBatch(opts: {
  language: Language;
  code: string;
  inputs: string[];
  timeLimitMs?: number;
  /** stdout kept per input (default 1 MB) */
  maxOutputBytes?: number;
}): Promise<BatchRunResult> {
  const { language, code, inputs } = opts;
  const limit = effectiveTimeLimit(language, opts.timeLimitMs);
  const keep = Math.max(KB, opts.maxOutputBytes ?? MB);
  const outcome = await executeJob({
    language,
    code,
    compileTimeoutMs: COMPILE_TIMEOUT_MS,
    task: {
      type: "run",
      runs: inputs.map((input) => ({ input, timeLimitMs: limit, captureBytes: keep })),
      budgetMs: testBudget(inputs.length, limit),
      killBytes: Math.max(OUTPUT_KILL_BYTES, keep),
    },
  });
  const pre = preflight(outcome, language, inputs.length);
  if (pre.kind === "compile_error") {
    return { status: "compile_error", compileOutput: pre.output, results: [], sandbox: outcome.sandbox };
  }
  if (pre.kind === "internal_error") {
    return { status: "internal_error", compileOutput: pre.message, results: [], sandbox: outcome.sandbox };
  }
  return {
    status: "ok",
    results: pre.runs.map((r) => ({
      status:
        r.status === "ok"
          ? "ok"
          : r.status === "timeout" || r.status === "skipped"
            ? "timeout"
            : r.status === "spawn_error"
              ? "internal_error"
              : "runtime_error",
      stdout: r.stdout,
      stderr: appendNote(truncateText(r.stderr).text, r.message),
      truncated: r.stdoutTruncated,
      timeMs: r.timeMs,
    })),
    sandbox: outcome.sandbox,
  };
}
