import "server-only";
import { z } from "zod";
import type { AgentTurnRequest, CodingEvaluation, ItemEvaluation, RunResult } from "@/lib/types";
import { speakComplexity, truncate } from "./code-facts";
import type { ItemContext, TurnContext } from "./context";

/**
 * Event payloads are loose (`Record<string, unknown>`): the room may send a RunResult, `{result}`, `{run}`,
 * or a hand-rolled summary. We accept any of them and fall back to the DB (code_runs / item evaluation).
 */

const testSchema = z
  .object({
    index: z.number().optional(),
    hidden: z.boolean().optional(),
    status: z.string(),
    input: z.string().optional(),
    expected: z.string().optional(),
    actual: z.string().optional(),
    stderr: z.string().optional(),
    timeMs: z.number().optional(),
  })
  .loose();

const runSchema = z
  .object({
    status: z.string(),
    passed: z.number(),
    total: z.number(),
    compileOutput: z.string().optional(),
    tests: z.array(testSchema).optional(),
  })
  .loose();

export interface RunInfo {
  status: RunResult["status"] | string;
  passed: number;
  total: number;
  compileOutput?: string;
  /** first failing VISIBLE (sample) test */
  firstFailure?: { index: number; input?: string; expected?: string; actual?: string; stderr?: string; status: string };
  /** custom-input run (no expected output to compare against) */
  custom: boolean;
  allPassed: boolean;
  errorKind: "compile" | "runtime" | "timeout" | null;
}

/** the room's compact summary: {custom, status, passed, total, firstFailing: {...} | null, compileError} */
const roomRunSchema = z
  .object({
    status: z.string(),
    passed: z.number(),
    total: z.number(),
    custom: z.boolean().optional(),
    compileError: z.string().nullish(),
    firstFailing: testSchema.nullish(),
  })
  .loose();

export function parseRunEvent(ev: Record<string, unknown> | undefined, item: ItemContext | null): RunInfo | null {
  const custom = Boolean(ev?.customInput ?? ev?.custom);
  const candidates: unknown[] = ev ? [ev.result, ev.run, ev] : [];
  for (const c of candidates) {
    const parsed = runSchema.safeParse(c);
    if (parsed.success && (parsed.data.tests || !("firstFailing" in parsed.data))) return toRunInfo(parsed.data, custom);
    const room = roomRunSchema.safeParse(c);
    if (room.success) {
      const r = room.data;
      return toRunInfo(
        {
          status: r.status,
          passed: r.passed,
          total: r.total,
          compileOutput: r.compileError ?? undefined,
          tests: r.firstFailing ? [{ ...r.firstFailing, hidden: false }] : [],
        },
        custom || r.custom === true,
      );
    }
  }
  const latest = item?.runs.find((r) => r.kind === "run");
  if (latest && Date.now() - Date.parse(latest.createdAt) < 120_000) return toRunInfo(latest.result, false);
  return null;
}

interface RunLike {
  status: string;
  passed: number;
  total: number;
  compileOutput?: string;
  tests?: {
    index?: number;
    hidden?: boolean;
    status: string;
    input?: string;
    expected?: string;
    actual?: string;
    stderr?: string;
  }[];
}

function toRunInfo(r: RunLike, customFlag: boolean): RunInfo {
  const tests = r.tests ?? [];
  const failing = tests.find((t) => !t.hidden && t.status !== "passed");
  const custom = customFlag;
  const errorKind =
    r.status === "compile_error"
      ? "compile"
      : r.status === "runtime_error"
        ? "runtime"
        : r.status === "timeout"
          ? "timeout"
          : failing?.status === "error"
            ? "runtime"
            : failing?.status === "timeout"
              ? "timeout"
              : null;
  return {
    status: r.status,
    passed: r.passed,
    total: r.total,
    compileOutput: r.compileOutput,
    firstFailure: failing
      ? {
          index: (failing.index ?? tests.indexOf(failing)) + 1,
          input: failing.input,
          expected: failing.expected,
          actual: failing.actual,
          stderr: failing.stderr,
          status: failing.status,
        }
      : undefined,
    custom,
    allPassed: !custom && r.total > 0 && r.passed === r.total && errorKind === null,
    errorKind,
  };
}

export function summarizeRun(run: RunInfo): string {
  if (run.custom) {
    return run.errorKind ? `Ran custom input — ${run.errorKind} error.` : "Ran their own custom input.";
  }
  if (run.errorKind === "compile") {
    return `Ran code: compile error — ${truncate(firstLines(run.compileOutput ?? "", 2), 160) || "no details"}.`;
  }
  let s = `Ran sample tests: ${run.passed}/${run.total} passed`;
  const f = run.firstFailure;
  if (f) {
    if (f.status === "error") s += `; test ${f.index} crashed (${truncate(lastLine(f.stderr ?? "runtime error"), 120)})`;
    else if (f.status === "timeout") s += `; test ${f.index} timed out`;
    else
      s += `; test ${f.index} failed (input ${quote(f.input)}, expected ${quote(f.expected)}, got ${quote(f.actual)})`;
  }
  return s + ".";
}

/** One line for the transcript's "system" row and the prompt. Post-submit only, so answers may appear. */
export function summarizeEvaluation(e: ItemEvaluation, item: ItemContext): string {
  if (e.kind === "coding") {
    const total = e.run.total;
    const passed = e.run.passed;
    const measured = e.complexity?.estimated && e.complexity.estimated !== "unknown" ? e.complexity.estimated : null;
    const parts = [`Submitted code: ${passed}/${total} tests passed (${Math.round(e.correctness * 100)}%)`];
    if (e.run.status === "compile_error") parts.push("it did not compile");
    if (measured) parts.push(`measured complexity about ${measured} vs optimal ${e.optimalComplexity}`);
    else parts.push(`optimal is ${e.optimalComplexity}`);
    if (e.static.issues.length) parts.push(`code notes: ${truncate(e.static.issues.slice(0, 2).join("; "), 140)}`);
    return parts.join("; ") + ".";
  }
  if (e.kind === "mcq") {
    const opts = item.mcq?.options ?? [];
    const chosen = opts[e.choiceIndex] ?? `option ${e.choiceIndex + 1}`;
    const right = opts[e.answerIndex] ?? `option ${e.answerIndex + 1}`;
    return e.correct
      ? `Answered "${truncate(item.title, 60)}": chose "${truncate(chosen, 80)}" — correct (${Math.round(e.timeSec)}s).`
      : `Answered "${truncate(item.title, 60)}": chose "${truncate(chosen, 80)}" — incorrect; correct was "${truncate(right, 80)}" (${Math.round(e.timeSec)}s).`;
  }
  const covered = e.coveredPoints.slice(0, 3).join("; ");
  const missed = e.missedPoints.slice(0, 3).join("; ");
  return `Submitted written answer: ${Math.round(e.score * 100)}%${covered ? `; covered: ${truncate(covered, 160)}` : ""}${missed ? `; missed: ${truncate(missed, 160)}` : ""}.`;
}

/**
 * Practice coaching after repeated failed submits: the likely CLASS of bug, phrased for Mira to name
 * ("too slow on the larger inputs"). Never includes hidden test data — only statuses and an exception name.
 */
export function failureClass(e: CodingEvaluation): string {
  const r = e.run;
  if (r.status === "compile_error") return "a compile error";
  const failing = r.tests.filter((t) => t.status !== "passed");
  const timeouts = failing.filter((t) => t.status === "timeout").length;
  const crash = failing.find((t) => t.status === "error");
  if (timeouts > 0 && timeouts >= failing.length / 2) return "it's too slow on the larger inputs — the complexity, not the logic";
  if (crash) {
    const name = crash.stderr?.match(/\b[A-Z][A-Za-z]*(?:Error|Exception)\b/g)?.at(-1);
    return `a crash on some inputs${name ? ` (${name})` : ""} — often an index running past the end, or an empty input`;
  }
  if (failing.length > 0 && failing.every((t) => t.hidden))
    return "wrong answers only on hidden cases — usually an edge case like an empty input, duplicates, negatives or the boundaries";
  return "wrong answers on some cases — likely an edge case or an off-by-one at the boundaries";
}

/** Text of the "system" transcript row for an event trigger (null = no row). */
export function systemRowText(ctx: TurnContext, req: AgentTurnRequest, run: RunInfo | null): string | null {
  const item = ctx.item;
  switch (req.trigger) {
    case "session_start":
      return "Session started.";
    case "item_started":
      if (!item) return null;
      return ctx.practice
        ? `Question ${item.index} started: ${item.title} (${item.row.kind}).`
        : `Item ${item.index} of ${ctx.totalItems} started: ${item.title} (${item.row.kind}).`;
    case "run_result":
      return run ? summarizeRun(run) : "Ran code.";
    case "submitted":
      if (item?.evaluation) return summarizeEvaluation(item.evaluation, item);
      return item ? `Submitted ${item.row.kind} item "${item.title}".` : "Submitted.";
    case "mcq_answered": {
      // the room sends mcq_answered when an MCQ is submitted (with its evaluation)
      if (item?.evaluation) return summarizeEvaluation(item.evaluation, item);
      const idx = numberField(req.event, "choiceIndex");
      return idx != null && item ? `Selected option ${String.fromCharCode(65 + idx)} on "${truncate(item.title, 60)}".` : null;
    }
    case "time_warning":
      return ctx.timed ? `${Math.max(0, Math.round(remainingMinutes(ctx, req)))} minutes remaining.` : null;
    case "session_end":
      return "Session ended.";
    default:
      return null;
  }
}

export function remainingMinutes(ctx: TurnContext, req: AgentTurnRequest): number {
  const sec = numberField(req.event, "remainingSec");
  const min = numberField(req.event, "minutesLeft") ?? numberField(req.event, "remainingMin");
  if (sec != null) return sec / 60;
  if (min != null) return min;
  return ctx.remainingSec / 60;
}

export function numberField(ev: Record<string, unknown> | undefined, key: string): number | null {
  const v = ev?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function describeComplexity(c: string | null | undefined): string {
  return c ? speakComplexity(c) : "unknown";
}

function quote(s: string | undefined): string {
  if (s === undefined) return "?";
  return `"${truncate(s.replace(/\n/g, " ⏎ "), 60)}"`;
}

function firstLines(s: string, n: number): string {
  return s.split("\n").filter((l) => l.trim()).slice(0, n).join(" ");
}

function lastLine(s: string): string {
  const lines = s.split("\n").filter((l) => l.trim());
  return lines[lines.length - 1] ?? s;
}
