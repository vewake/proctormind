import "server-only";
import { effectiveTimeLimit, getRunnerMode, runBatch as runnerBatch } from "../runner";
import type { Language } from "@/lib/types";

/**
 * Adapter over the runner for verification work: run one program on many stdin inputs in a single
 * sandbox job (the runner's `runBatch`) and get every raw stdout back.
 *
 * The runner executes at most 2 jobs at a time (FIFO). Generation is background work, so it holds at
 * most ONE runner slot process-wide — a candidate's run/submit never queues behind a pile of
 * verification jobs.
 */

export interface ProgramRun {
  status: "ok" | "error" | "timeout";
  stdout: string;
  stderr: string;
  timeMs: number;
  /** stdout exceeded the capture limit and was cut */
  truncated: boolean;
}

export interface BatchRun {
  /** compiler output when the program did not compile (then `runs` is empty) */
  compileError: string | null;
  runs: ProgramRun[];
  /** wall time of the whole call, queueing included */
  wallMs: number;
}

export async function sandboxAvailable(): Promise<boolean> {
  try {
    return (await getRunnerMode()) !== "unavailable";
  } catch {
    return false;
  }
}

// ───────────── one generator job at a time (process-wide) ─────────────

const slot = ((globalThis as unknown as { __pmGenSandbox?: { chain: Promise<void> } }).__pmGenSandbox ??= {
  chain: Promise.resolve(),
});

function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = slot.chain.then(fn, fn);
  slot.chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** The runner scales limits per language (Python gets several times the base); invert that. */
function baseLimitFor(language: Language, effectiveMs: number): number {
  const perSecond = effectiveTimeLimit(language, 1000) / 1000;
  return Math.max(200, Math.ceil(effectiveMs / Math.max(1, perSecond)));
}

/**
 * Run `code` on every input. `limitMs` is the wall limit per input for this language (already
 * effective, not the runner's base limit). Throws on runner infrastructure failures.
 */
export function runBatch(
  language: Language,
  code: string,
  inputs: string[],
  limitMs: number,
  opts?: {
    maxOutputBytes?: number;
    /** interactive work (e.g. scaling inputs for a submission): skip the background generator queue */
    priority?: boolean;
  },
): Promise<BatchRun> {
  if (inputs.length === 0) return Promise.resolve({ compileError: null, runs: [], wallMs: 0 });
  const started = Date.now();
  const job = async (): Promise<BatchRun> => {
    const res = await runnerBatch({
      language,
      code,
      inputs,
      timeLimitMs: baseLimitFor(language, limitMs),
      maxOutputBytes: opts?.maxOutputBytes,
    });
    const wallMs = Date.now() - started;
    if (res.status === "compile_error") {
      return { compileError: res.compileOutput?.trim() || "compilation failed", runs: [], wallMs };
    }
    if (res.status === "internal_error") throw new Error(`sandbox: ${res.compileOutput ?? "internal error"}`);
    const runs: ProgramRun[] = inputs.map((_, i) => {
      const r = res.results[i];
      if (!r) return { status: "error", stdout: "", stderr: "not executed", timeMs: 0, truncated: false };
      if (r.status === "internal_error") throw new Error(`sandbox: ${r.stderr || "internal error"}`);
      const status = r.status === "ok" ? "ok" : r.status === "timeout" ? "timeout" : "error";
      return { status, stdout: r.stdout, stderr: r.stderr, timeMs: r.timeMs, truncated: r.truncated };
    });
    return { compileError: null, runs, wallMs };
  };
  return opts?.priority ? job() : exclusive(job);
}
