import "server-only";
import type { OutputChecker } from "@/lib/types";

/**
 * Output comparison: normalize CRLF/CR to LF, trim trailing whitespace on every line, ignore
 * trailing blank lines. Leading whitespace and blank lines in the middle still matter.
 */
export function normalizeOutput(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t\f\v]+$/, ""));
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

/** A plain decimal / scientific number token ("3", "-0.500000", "1e-7"); "nan"/"inf" are compared as words. */
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function tokenMatches(actual: string, expected: string, absTol: number, relTol: number): boolean {
  if (actual === expected) return true;
  if (!NUMBER.test(actual) || !NUMBER.test(expected)) return false;
  const a = Number(actual);
  const e = Number(expected);
  if (!Number.isFinite(a) || !Number.isFinite(e)) return false;
  return Math.abs(a - e) <= absTol + relTol * Math.abs(e);
}

/**
 * Real-valued answers: same lines (after normalization), same number of whitespace-separated tokens per
 * line; numeric tokens match within |a − e| ≤ absTol + relTol·|e|, every other token exactly.
 */
export function floatOutputsMatch(actual: string, expected: string, absTol: number, relTol: number): boolean {
  const al = normalizeOutput(actual).split("\n");
  const el = normalizeOutput(expected).split("\n");
  if (al.length !== el.length) return false;
  for (let i = 0; i < el.length; i++) {
    const at = al[i].trim().split(/\s+/).filter(Boolean);
    const et = el[i].trim().split(/\s+/).filter(Boolean);
    if (at.length !== et.length) return false;
    for (let j = 0; j < et.length; j++) if (!tokenMatches(at[j], et[j], absTol, relTol)) return false;
  }
  return true;
}

/** Compare stdout with the expected output under the problem's checker (default: exact). */
export function outputsMatch(actual: string, expected: string, checker?: OutputChecker | null): boolean {
  if (checker?.kind === "float") {
    const abs = Number.isFinite(checker.absTol) && checker.absTol >= 0 ? checker.absTol : 0;
    const rel = Number.isFinite(checker.relTol) && checker.relTol >= 0 ? checker.relTol : 0;
    return floatOutputsMatch(actual, expected, abs, rel);
  }
  return normalizeOutput(actual) === normalizeOutput(expected);
}
