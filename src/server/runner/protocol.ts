import { z } from "zod";
import type { Language } from "@/lib/types";

/**
 * Wire format between the host and docker/runner/harness.mjs (JSON on the harness's stdin, one
 * nonce-delimited JSON block on its stdout). Bump PROTOCOL_VERSION in both places together.
 * No "server-only" import: scripts/runner-setup.ts uses this too.
 */
export const PROTOCOL_VERSION = 1;

export interface RunSpec {
  input: string;
  timeLimitMs: number;
  /** stdout bytes to keep and return (the host compares against the expected output) */
  captureBytes: number;
}

export interface BenchSize {
  n: number;
  input: string;
  /** size added beyond the problem's own list, only run while the signal is still below noise */
  extra: boolean;
}

export type HarnessTask =
  | { type: "run"; runs: RunSpec[]; budgetMs: number; killBytes: number }
  | {
      type: "bench";
      /** trivial input for the startup baseline (null → bare-runtime baseline) */
      tiny: string | null;
      tinyCapMs: number;
      sizes: BenchSize[];
      capMs: number;
      budgetMs: number;
      repeatBelowMs: number;
      targetWorkMs: number;
    };

export interface HarnessJob {
  v: number;
  nonce: string;
  sandbox: "docker" | "local";
  language: Language;
  code: string;
  workDir: string;
  memoryMb: number;
  compileTimeoutMs: number;
  /** node binary for JavaScript programs (local mode uses the server's own node) */
  node?: string;
  task: HarnessTask;
}

const runRecord = z.object({
  status: z.enum(["ok", "runtime_error", "timeout", "output_limit", "skipped", "spawn_error"]),
  exitCode: z.number().nullable(),
  signal: z.string().nullable(),
  stdout: z.string(),
  stdoutBytes: z.number(),
  stdoutTruncated: z.boolean(),
  stderr: z.string(),
  timeMs: z.number(),
  message: z.string().nullable(),
});

const benchPoint = z.object({
  n: z.number(),
  status: z.enum(["ok", "timeout", "error"]),
  times: z.array(z.number()),
  capMs: z.number(),
  message: z.string().optional(),
});

export const harnessResultSchema = z.object({
  v: z.number(),
  internalError: z.string().optional(),
  compile: z
    .object({
      ok: z.boolean(),
      timeMs: z.number(),
      output: z.string(),
      missing: z.string().nullable(),
    })
    .optional(),
  runs: z.array(runRecord).optional(),
  bench: z
    .object({
      baseline: z.object({ source: z.enum(["tiny", "runtime"]).nullable(), times: z.array(z.number()) }),
      points: z.array(benchPoint),
      stoppedBy: z.enum(["done", "timeout", "error", "budget", "enough"]),
    })
    .nullable()
    .optional(),
});

export type HarnessResult = z.infer<typeof harnessResultSchema>;
export type HarnessRun = z.infer<typeof runRecord>;
export type HarnessBench = NonNullable<HarnessResult["bench"]>;

export function resultMarkers(nonce: string) {
  return { begin: `@@PM_RESULT_BEGIN ${nonce}@@`, end: `@@PM_RESULT_END ${nonce}@@` };
}

/** Extract and validate the harness's result block from its stdout. */
export function parseHarnessOutput(stdout: string, nonce: string): HarnessResult | null {
  const { begin, end } = resultMarkers(nonce);
  const b = stdout.lastIndexOf(begin);
  if (b < 0) return null;
  const e = stdout.indexOf(end, b + begin.length);
  if (e < 0) return null;
  try {
    const parsed = harnessResultSchema.safeParse(JSON.parse(stdout.slice(b + begin.length, e)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
