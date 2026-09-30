/**
 * Minimal assertions for the smoke suite (built on node:assert; no dependencies). Every helper throws an
 * AssertionError with a readable message; `message` arguments say what was being checked.
 */
import nodeAssert from "node:assert/strict";

export class AssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssertionError";
  }
}

const show = (v: unknown): string => {
  if (typeof v === "string") return JSON.stringify(v.length > 300 ? `${v.slice(0, 300)}…` : v);
  try {
    const s = JSON.stringify(v);
    return s === undefined ? String(v) : s.length > 300 ? `${s.slice(0, 300)}…` : s;
  } catch {
    return String(v);
  }
};

export function fail(message: string): never {
  throw new AssertionError(message);
}

export function ok(cond: unknown, message: string): asserts cond {
  if (!cond) fail(message);
}

export function eq<T>(actual: T, expected: T, message: string): void {
  if (!Object.is(actual, expected)) fail(`${message}: expected ${show(expected)}, got ${show(actual)}`);
}

export function deepEq(actual: unknown, expected: unknown, message: string): void {
  try {
    nodeAssert.deepStrictEqual(actual, expected);
  } catch {
    fail(`${message}: expected ${show(expected)}, got ${show(actual)}`);
  }
}

export function inRange(n: number, lo: number, hi: number, message: string): void {
  if (!(typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi)) fail(`${message}: ${show(n)} not in [${lo}, ${hi}]`);
}

export function includes(haystack: string | readonly unknown[], needle: unknown, message: string): void {
  const hit = typeof haystack === "string" ? haystack.includes(String(needle)) : haystack.includes(needle);
  if (!hit) fail(`${message}: ${show(needle)} not found in ${show(haystack)}`);
}

export function notIncludes(haystack: string | readonly unknown[], needle: unknown, message: string): void {
  if (typeof haystack === "string") {
    const at = haystack.indexOf(String(needle));
    if (at >= 0) fail(`${message}: ${show(needle)} unexpectedly found in …${haystack.slice(Math.max(0, at - 120), at + String(needle).length + 120)}…`);
    return;
  }
  if (haystack.includes(needle)) fail(`${message}: ${show(needle)} unexpectedly found in ${show(haystack)}`);
}

export function match(s: string, re: RegExp, message: string): void {
  if (!re.test(s)) fail(`${message}: ${show(s)} does not match ${re}`);
}

export function noMatch(s: string, re: RegExp, message: string): void {
  const m = new RegExp(re.source, re.flags.replace("g", "")).exec(s);
  if (m) fail(`${message}: …${s.slice(Math.max(0, m.index - 120), m.index + m[0].length + 120)}… unexpectedly matches ${re}`);
}

/** The value, asserted non-null / defined. */
export function some<T>(v: T | null | undefined, message: string): T {
  if (v === null || v === undefined) fail(`${message}: got ${show(v)}`);
  return v;
}

function statusOf(err: unknown): number | undefined {
  const s = (err as { status?: unknown } | null)?.status;
  return typeof s === "number" ? s : undefined;
}

/** `fn` throws an HttpError-like error with this status (sync or async). Returns the error. */
export async function rejectsStatus(fn: () => unknown, status: number, message: string): Promise<Error> {
  let threw: unknown = undefined;
  try {
    await fn();
  } catch (err) {
    threw = err;
  }
  if (threw === undefined) fail(`${message}: expected an error with status ${status}, but nothing was thrown`);
  if (statusOf(threw) !== status) {
    fail(`${message}: expected status ${status}, got ${statusOf(threw) ?? "no status"} (${threw instanceof Error ? threw.message : String(threw)})`);
  }
  return threw as Error;
}

/** `fn` throws anything (sync or async). Returns the error. */
export async function rejects(fn: () => unknown, message: string): Promise<unknown> {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  fail(`${message}: expected an error, but nothing was thrown`);
}

/** Every key path in `value` (deep), for "this field never leaks" checks. */
export function keysDeep(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) keysDeep(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysDeep(v, out);
    }
  }
  return out;
}

export function noKeys(value: unknown, keys: string[], message: string): void {
  const all = keysDeep(value);
  const found = keys.filter((k) => all.has(k));
  if (found.length) fail(`${message}: forbidden key(s) ${found.join(", ")} present`);
}

/** Poll `cond` until true (or fail after `timeoutMs`). For fire-and-forget work the app starts itself. */
export async function eventually(cond: () => boolean | Promise<boolean>, message: string, timeoutMs = 5000): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    if (await cond()) return;
    if (Date.now() > until) fail(`${message} (waited ${timeoutMs} ms)`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
