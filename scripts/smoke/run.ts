/**
 * ProctorMind smoke suite — fast, deterministic, OFFLINE regression tests that call the server modules
 * directly (no HTTP server, no browser, nothing written to .next/).
 *
 *   NODE_OPTIONS=--conditions=react-server pnpm exec tsx --tsconfig tsconfig.json scripts/smoke/run.ts [filter…]
 *
 * (`--conditions=react-server` makes `import "server-only"` resolve to its no-op build.)
 *
 * - Discovers scripts/smoke/*.test.ts (alphabetical) and runs every test in sequence; prints ✓ / ✗ / - (skip)
 *   with timings; exits 1 when anything failed.
 * - filter: only suites whose file name or test name contains one of the given substrings
 *   (e.g. `… run.ts engine labs`).
 * - Offline by construction: LLM_DISABLED=1, DEEPGRAM_DISABLED=1, API keys removed from the environment, a
 *   throwaway SQLite database in os.tmpdir() (see scripts/smoke/lib/env.ts for SMOKE_DB=copy / SMOKE_KEEP=1),
 *   RUNNER_MODE=local (runner-backed checks skip themselves when no python3 / Docker is available).
 * - App logs are captured per test and only printed for failing tests (SMOKE_VERBOSE=1 prints everything).
 */
import fs from "node:fs";
import path from "node:path";
import { cleanupEnv, prepareEnv } from "./lib/env";
import { SkipError, isSuite, type Suite, type TestFn } from "./lib/harness";

const out = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  info: console.info.bind(console),
  debug: console.debug.bind(console),
};
const verbose = process.env.SMOKE_VERBOSE === "1";
const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = paint(32);
const red = paint(31);
const yellow = paint(33);
const dim = paint(2);
const bold = paint(1);

// ───────────────────────────── log capture ─────────────────────────────

let captured: string[] = [];
function capture(): void {
  captured = [];
  if (verbose) return;
  const keep =
    (level: string) =>
    (...args: unknown[]) =>
      captured.push(
        `[${level}] ${args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : typeof a === "string" ? a : safeJson(a))).join(" ")}`,
      );
  console.log = keep("log");
  console.info = keep("info");
  console.debug = keep("debug");
  console.warn = keep("warn");
  console.error = keep("error");
}
function release(): string[] {
  Object.assign(console, out);
  const logs = captured;
  captured = [];
  return logs;
}
function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

const unhandled: string[] = [];
process.on("unhandledRejection", (reason) => {
  unhandled.push(reason instanceof Error ? (reason.stack ?? reason.message) : String(reason));
});

// ───────────────────────────── running ─────────────────────────────

type Outcome = { status: "pass" | "fail" | "skip"; ms: number; error?: string; logs?: string[] };

async function withTimeout(fn: TestFn, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve().then(fn),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function runOne(fn: TestFn, timeoutMs: number): Promise<Outcome> {
  const t0 = performance.now();
  capture();
  try {
    await withTimeout(fn, timeoutMs);
    const logs = release();
    return { status: "pass", ms: performance.now() - t0, logs };
  } catch (err) {
    const logs = release();
    const ms = performance.now() - t0;
    if (err instanceof SkipError) return { status: "skip", ms, error: err.reason };
    const msg = err instanceof Error ? (err.name === "AssertionError" ? `${err.message}` : (err.stack ?? err.message)) : String(err);
    return { status: "fail", ms, error: msg, logs };
  }
}

function fmtMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}

function indent(s: string, pad: string): string {
  return s
    .split("\n")
    .map((l) => pad + l)
    .join("\n");
}

async function main(): Promise<number> {
  const started = performance.now();
  const env = await prepareEnv();
  const filters = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  const dir = __dirname;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".test.ts"))
    .sort();

  out.log(bold("ProctorMind smoke suite"));
  out.log(dim(`  db: ${env.dbPath} (${env.dbSource})  runner: RUNNER_MODE=${process.env.RUNNER_MODE}  llm: off  deepgram: off`));
  if (filters.length) out.log(dim(`  filter: ${filters.join(", ")}`));

  let pass = 0;
  let failN = 0;
  let skipN = 0;
  const failures: string[] = [];

  for (const file of files) {
    const base = file.replace(/\.test\.ts$/, "");
    let suite: Suite;
    try {
      const mod = (await import(path.join(dir, file))) as { default?: unknown };
      const s = mod.default;
      if (!isSuite(s)) throw new Error(`${file} must \`export default defineSuite(...)\``);
      suite = s;
    } catch (err) {
      failN++;
      failures.push(`${file}: failed to load`);
      out.log(`\n${bold(base)}\n  ${red("✗")} load ${file}\n${indent(err instanceof Error ? (err.stack ?? err.message) : String(err), "      ")}`);
      continue;
    }
    const suiteMatches = filters.length === 0 || filters.some((f) => base.includes(f) || suite.name.includes(f));
    const tests = suite.tests.filter((t) => suiteMatches || filters.some((f) => t.name.includes(f)));
    if (tests.length === 0) continue;

    out.log(`\n${bold(suite.name)} ${dim(`(${file})`)}`);
    let hookFailed: string | null = null;
    for (const hook of suite.before) {
      const r = await runOne(hook, 30_000);
      if (r.status === "fail") {
        hookFailed = r.error ?? "before hook failed";
        failN++;
        failures.push(`${suite.name} › before`);
        out.log(`  ${red("✗")} before hook ${dim(fmtMs(r.ms))}\n${indent(hookFailed, "      ")}`);
        for (const l of r.logs ?? []) out.log(dim(indent(l, "      ")));
        break;
      }
      if (r.status === "skip") {
        hookFailed = `skipped: ${r.error}`;
        break;
      }
    }
    for (const t of tests) {
      if (hookFailed) {
        skipN++;
        out.log(`  ${yellow("-")} ${t.name} ${dim("(before hook did not complete)")}`);
        continue;
      }
      if (!t.fn) {
        skipN++;
        out.log(`  ${yellow("-")} ${t.name} ${yellow(`SKIP: ${t.skip ?? ""}`)}`);
        continue;
      }
      const r = await runOne(t.fn, t.timeoutMs);
      if (r.status === "pass") {
        pass++;
        out.log(`  ${green("✓")} ${t.name} ${dim(fmtMs(r.ms))}`);
      } else if (r.status === "skip") {
        skipN++;
        out.log(`  ${yellow("-")} ${t.name} ${yellow(`SKIP: ${r.error}`)} ${dim(fmtMs(r.ms))}`);
      } else {
        failN++;
        failures.push(`${suite.name} › ${t.name}`);
        out.log(`  ${red("✗")} ${t.name} ${dim(fmtMs(r.ms))}\n${indent(r.error ?? "", "      ")}`);
        const logs = r.logs ?? [];
        if (logs.length) out.log(dim(indent(`app output:\n${logs.slice(-30).join("\n")}`, "      ")));
      }
    }
    for (const hook of suite.after) {
      const r = await runOne(hook, 30_000);
      if (r.status === "fail") {
        failN++;
        failures.push(`${suite.name} › after`);
        out.log(`  ${red("✗")} after hook\n${indent(r.error ?? "", "      ")}`);
      }
    }
  }

  // let fire-and-forget work the app started (background report builds…) settle before judging
  await new Promise((r) => setTimeout(r, 50));
  if (unhandled.length) {
    failN++;
    failures.push("unhandled promise rejections");
    out.log(`\n${red("✗")} ${unhandled.length} unhandled promise rejection(s):\n${indent(unhandled.slice(0, 5).join("\n---\n"), "    ")}`);
  }

  const total = performance.now() - started;
  out.log(
    `\n${failN ? red(bold(`${failN} failed`)) : green(bold("all passed"))} · ${pass} passed · ${skipN} skipped · ${fmtMs(total)}`,
  );
  if (failures.length) out.log(red(failures.map((f) => `  ✗ ${f}`).join("\n")));
  if (env.keep) out.log(dim(`kept ${env.dir}`));
  cleanupEnv();
  return failN ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    Object.assign(console, out);
    console.error(err);
    cleanupEnv();
    process.exit(2);
  },
);
