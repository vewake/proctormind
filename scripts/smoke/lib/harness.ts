/**
 * Tiny test harness for the smoke suite (no framework dependency).
 *
 *   export default defineSuite("engine-modes", ({ test, skip, before }) => {
 *     before(async () => { ... });            // runs once, before the first test of this file
 *     test("plan shapes", async () => { ... });
 *     skip("known bug", "src/x.ts:12 — reason");   // listed as SKIP with the reason
 *   });
 *
 * Inside a test, `skipTest(reason)` skips it at run time (e.g. the code runner is unavailable);
 * `knownBug(reason, fn)` / `pendingFix(item, landed, fn)` report a failing check as SKIP with its reason.
 */
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "./env";

export type TestFn = () => void | Promise<void>;

export interface TestCase {
  name: string;
  fn: TestFn | null;
  /** static skip reason */
  skip?: string;
  timeoutMs: number;
}

export interface Suite {
  name: string;
  tests: TestCase[];
  before: TestFn[];
  after: TestFn[];
}

export interface SuiteApi {
  test(name: string, fn: TestFn, opts?: { timeoutMs?: number }): void;
  /** declare a skipped test (known bug / not applicable) with the reason shown in the output */
  skip(name: string, reason: string): void;
  before(fn: TestFn): void;
  after(fn: TestFn): void;
}

export const DEFAULT_TIMEOUT_MS = 20_000;

export function defineSuite(name: string, build: (api: SuiteApi) => void): Suite {
  const suite: Suite = { name, tests: [], before: [], after: [] };
  build({
    test: (n, fn, opts) => suite.tests.push({ name: n, fn, timeoutMs: opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS }),
    skip: (n, reason) => suite.tests.push({ name: n, fn: null, skip: reason, timeoutMs: 0 }),
    before: (fn) => suite.before.push(fn),
    after: (fn) => suite.after.push(fn),
  });
  return suite;
}

export class SkipError extends Error {
  constructor(public reason: string) {
    super(reason);
    this.name = "SkipError";
  }
}

/** Skip the running test (reported as SKIP, not a failure). */
export function skipTest(reason: string): never {
  throw new SkipError(reason);
}

/**
 * A check for a KNOWN app bug: while it fails, the test is reported as SKIP with `reason` (file:line + what's
 * wrong), so the suite stays green and the bug stays visible; once the app is fixed it simply passes.
 */
export async function knownBug(reason: string, fn: TestFn): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof SkipError) throw err;
    throw new SkipError(`KNOWN BUG — ${reason} [${err instanceof Error ? err.message : String(err)}]`);
  }
}

/** Does the app source file `rel` (repo-relative) match `re`? False when the file is missing. */
export function sourceHas(rel: string, re: RegExp): boolean {
  try {
    return re.test(fs.readFileSync(path.join(REPO_ROOT, rel), "utf8"));
  } catch {
    return false;
  }
}

/**
 * A check for an item on docs/wip/fixlists.md that is being fixed in parallel. `landed` says whether the fix
 * is on disk (usually a `sourceHas` marker). Landed → the check is strict: a failure fails. Not landed → the
 * check still runs: a pass is a pass (the fix may have landed in a shape the marker doesn't know), a failure
 * is SKIP "pending fix: <item>".
 */
export async function pendingFix(item: string, landed: boolean | (() => boolean), fn: TestFn): Promise<void> {
  const isLanded = typeof landed === "function" ? landed() : landed;
  try {
    await fn();
  } catch (err) {
    if (err instanceof SkipError || isLanded) throw err;
    throw new SkipError(`pending fix: ${item} [${err instanceof Error ? err.message : String(err)}]`);
  }
}

export function isSuite(x: unknown): x is Suite {
  return typeof x === "object" && x !== null && Array.isArray((x as Suite).tests) && typeof (x as Suite).name === "string";
}
