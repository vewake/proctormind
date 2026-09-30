import "server-only";
import type { Language } from "@/lib/types";

export const DEFAULT_TIME_LIMIT_MS = 2000;
export const COMPILE_TIMEOUT_MS = 20_000;
/** Wall budget for one test run: after it is used up (by timeouts) the remaining tests are not run. */
export const TEST_BUDGET_MS = 20_000;
export const KB = 1024;
export const MB = 1024 * KB;
/** Per-test stdout/stderr kept in results. */
export const OUTPUT_KEEP_BYTES = 64 * KB;
/** A program writing more than this is killed. */
export const OUTPUT_KILL_BYTES = 8 * MB;

/** Slower runtimes get proportionally more time (plus JVM startup for Java). */
const LANGUAGE_TIME: Record<Language, { factor: number; extraMs: number }> = {
  cpp: { factor: 1, extraMs: 0 },
  javascript: { factor: 1.5, extraMs: 0 },
  python: { factor: 3, extraMs: 0 },
  java: { factor: 2, extraMs: 500 },
};

export function effectiveTimeLimit(language: Language, baseMs: number | undefined): number {
  const base = baseMs && baseMs > 0 ? baseMs : DEFAULT_TIME_LIMIT_MS;
  const { factor, extraMs } = LANGUAGE_TIME[language];
  return Math.round(base * factor + extraMs);
}

export function truncateText(text: string, maxBytes = OUTPUT_KEEP_BYTES): { text: string; truncated: boolean } {
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return { text, truncated: false };
  // cut on a character boundary
  const cut = Buffer.from(text, "utf8").subarray(0, maxBytes).toString("utf8").replace(/�$/, "");
  return { text: cut, truncated: true };
}
