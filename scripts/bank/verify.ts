/**
 * Question-bank verification.
 *
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/bank/verify.ts [--only=<id>] [--skip-python] [--skip-starters]
 *
 * Coding problems:
 *   1. hand-written example outputs == TS reference
 *   2. TS reference == brute force (scripts/bank/brutes.ts) on hundreds of small random inputs
 *   3. independent Python solution (scripts/bank/solutions/<id>.py) passes every test within the time limit,
 *      and is timed on the scaling sizes
 *   4. starter code in all 4 languages compiles, runs on the first example, and reads the largest test in time
 * MCQs: every template instantiated for many seeds (4 distinct options, valid answer index, deterministic).
 * Everything: unique ids, canonical tags, field shapes.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { isDeepStrictEqual } from "node:util";
import type { CodingProblem, ComplexityClass, Language, McqInstance, TestCase } from "@/lib/types";
import { isTag } from "@/lib/tags";

const args = new Set(process.argv.slice(2));
const only = [...args].find((a) => a.startsWith("--only="))?.slice("--only=".length);
const skipPython = args.has("--skip-python");
const skipStarters = args.has("--skip-starters");

const ROOT = path.resolve(__dirname, "../..");
const SOLUTIONS = path.join(__dirname, "solutions");

const failures: string[] = [];
const warnings: string[] = [];
function fail(msg: string) {
  failures.push(msg);
  console.log(`  FAIL ${msg}`);
}
function check(cond: boolean, msg: string) {
  if (!cond) fail(msg);
}

const COMPLEXITY: ComplexityClass[] = ["O(1)", "O(log n)", "O(n)", "O(n log n)", "O(n^2)", "O(n^3)", "O(2^n)", "unknown"];

function normalize(s: string): string {
  return s
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trimEnd();
}

interface RunOutcome {
  code: number | null;
  stdout: string;
  stderr: string;
  ms: number;
  timedOut: boolean;
}

function run(cmd: string, argv: string[], input: string, opts: { cwd?: string; timeoutMs?: number } = {}): Promise<RunOutcome> {
  return new Promise((resolve) => {
    const start = performance.now();
    const child = spawn(cmd, argv, { cwd: opts.cwd, stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, opts.timeoutMs ?? 30000);
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.stdin.on("error", () => {});
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
        ms: performance.now() - start,
        timedOut,
      });
    });
    child.stdin.end(input);
  });
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

// ───────────────────────────── MCQ ─────────────────────────────

function checkMcqInstance(id: string, inst: McqInstance, where: string) {
  const ctx = `${id}${where}`;
  check(typeof inst.prompt === "string" && inst.prompt.trim().length > 10, `${ctx}: prompt too short`);
  check(inst.options.length === 4, `${ctx}: expected 4 options, got ${inst.options.length}`);
  const trimmed = inst.options.map((o) => o.trim());
  check(new Set(trimmed).size === trimmed.length, `${ctx}: duplicate options ${JSON.stringify(inst.options)}`);
  check(trimmed.every((o) => o.length > 0), `${ctx}: empty option`);
  check(Number.isInteger(inst.answerIndex) && inst.answerIndex >= 0 && inst.answerIndex < inst.options.length, `${ctx}: bad answerIndex`);
  check(inst.explanation.trim().length > 10, `${ctx}: explanation too short`);
  const blob = [inst.prompt, ...inst.options, inst.explanation].join(" | ");
  check(!/undefined|NaN|Infinity|\[object /.test(blob), `${ctx}: suspicious text: ${blob.slice(0, 200)}`);
}

// ───────────────────────────── main ─────────────────────────────

async function main() {
  const t0 = performance.now();
  const bank = await import("@/server/bank");
  const loadMs = performance.now() - t0;
  const { codingInternals } = await import("@/server/bank/coding/_kit");
  const { brutes, tinyOnly } = await import("./brutes");

  console.log(`bank import: ${loadMs.toFixed(0)} ms (includes tsx transpilation on a cold cache)`);

  const items = bank.allBankItems();
  // ── global shape checks
  const ids = new Set<string>();
  for (const it of items) {
    check(!ids.has(it.id), `duplicate id ${it.id}`);
    ids.add(it.id);
    check(/^[a-z0-9-]+$/.test(it.id), `${it.id}: id must be kebab-case`);
    check([1, 2, 3, 4, 5].includes(it.difficulty), `${it.id}: bad difficulty`);
    check(it.title.trim().length > 2, `${it.id}: missing title`);
    check(it.topics.length > 0, `${it.id}: no topics`);
    check(it.tags.length > 0, `${it.id}: no tags`);
    for (const t of it.tags) check(isTag(t), `${it.id}: unknown tag "${t}"`);
    check(new Set(it.tags).size === it.tags.length, `${it.id}: duplicate tags`);
    check(bank.getBankItem(it.id) === it, `${it.id}: getBankItem mismatch`);
  }

  // ── conceptual
  for (const q of bank.conceptualQuestions) {
    check(q.prompt.trim().length > 20, `${q.id}: prompt too short`);
    check(q.rubric.length >= 4 && q.rubric.length <= 6, `${q.id}: rubric must have 4–6 points (has ${q.rubric.length})`);
    check(q.followUps.length >= 2 && q.followUps.length <= 4, `${q.id}: followUps must have 2–4 (has ${q.followUps.length})`);
  }

  // ── MCQ
  const positions = [0, 0, 0, 0];
  for (const q of bank.mcqQuestions) {
    check(Boolean(q.static) !== Boolean(q.generate), `${q.id}: needs exactly one of static/generate`);
    if (q.static) {
      checkMcqInstance(q.id, q.static, "");
      positions[q.static.answerIndex]++;
    }
    if (q.generate) {
      const prompts = new Set<string>();
      for (let seed = 1; seed <= 400; seed++) {
        const a = bank.instantiateMcq(q, seed);
        const b = bank.instantiateMcq(q, seed);
        if (!isDeepStrictEqual(a, b)) {
          fail(`${q.id}: not deterministic for seed ${seed}`);
          break;
        }
        checkMcqInstance(q.id, a, ` (seed ${seed})`);
        positions[a.answerIndex]++;
        prompts.add(a.prompt);
        if (failures.length > 50) break;
      }
      check(prompts.size >= 8, `${q.id}: only ${prompts.size} distinct prompts over 400 seeds`);
    }
  }
  console.log(`mcq answer positions (A/B/C/D): ${positions.join(" / ")}`);

  // ── coding
  const internals = new Map(codingInternals().map((c) => [c.id, c]));
  const problems = bank.codingProblems.filter((p) => !only || p.id === only);
  const report: string[] = [];

  for (const p of problems) {
    console.log(`\n[${p.id}] d${p.difficulty} ${p.title}`);
    const ci = internals.get(p.id);
    if (!ci) {
      fail(`${p.id}: no internals registered`);
      continue;
    }
    // shape
    check(p.examples.length >= 2 && p.examples.length <= 3, `${p.id}: 2–3 examples expected`);
    check(p.followUps.length >= 3 && p.followUps.length <= 5, `${p.id}: 3–5 followUps expected`);
    check(p.hints.length >= 2 && p.hints.length <= 3, `${p.id}: 2–3 hints expected`);
    check(COMPLEXITY.includes(p.optimal.time as ComplexityClass), `${p.id}: optimal.time "${p.optimal.time}" is not a ComplexityClass`);
    check(p.constraints.length > 0, `${p.id}: no constraints`);
    check(typeof p.timeLimitMs === "number", `${p.id}: no timeLimitMs`);
    for (const lang of ["python", "javascript", "cpp", "java"] as Language[]) {
      check((p.starterCode[lang] ?? "").includes("Write your solution here"), `${p.id}: ${lang} starter lacks placeholder`);
    }
    if (p.scaling) {
      const s = p.scaling.sizes;
      check(s.length >= 4 && s.length <= 5 && s.every((v, i) => i === 0 || v > s[i - 1]), `${p.id}: scaling sizes must be 4–5 increasing`);
      check(p.scaling.generate(s[0]) === p.scaling.generate(s[0]), `${p.id}: scaling.generate not deterministic`);
    } else {
      warnings.push(`${p.id}: no scaling`);
    }

    // 1. examples
    for (const [i, ex] of p.examples.entries()) {
      const got = ci.reference(`${ex.input}\n`);
      check(got === ex.output, `${p.id}: example ${i + 1} output "${ex.output}" but reference says "${got}"`);
    }

    // tests (lazy build timing)
    const tb = performance.now();
    const tests: TestCase[] = p.tests;
    const buildMs = performance.now() - tb;
    check(tests === p.tests, `${p.id}: tests not memoized`);
    check(tests.length >= 8 && tests.length <= 16, `${p.id}: ${tests.length} tests (want ~8–15)`);
    check(tests.filter((t) => !t.hidden).length === p.examples.length, `${p.id}: visible tests must equal examples`);
    for (const [i, t] of tests.entries()) {
      check(t.input.endsWith("\n"), `${p.id}: test ${i} input lacks trailing newline`);
      check(t.expected.length > 0, `${p.id}: test ${i} has empty expected output`);
    }
    const inputBytes = tests.reduce((a, t) => a + t.input.length, 0);

    // 2. brute cross-check
    const brute = brutes[p.id];
    let bruteChecks = 0;
    if (!brute) fail(`${p.id}: no brute force in scripts/bank/brutes.ts`);
    else {
      const { seededRng } = await import("@/server/bank/rng");
      outer: for (let n = 1; n <= 8; n++) {
        for (let s = 0; s < 45; s++) {
          const input = ci.generate(seededRng(n * 1000 + s + 17), n);
          const a = ci.reference(input);
          const b = brute(input);
          bruteChecks++;
          if (a !== b) {
            fail(`${p.id}: reference "${a}" != brute "${b}" on input:\n${input}`);
            break outer;
          }
        }
      }
      // also the hand-picked/visible tests that are small enough for the brute force
      for (const t of tests) {
        if (t.input.length > 400 || tinyOnly.has(p.id)) continue;
        bruteChecks++;
        const b = brute(t.input);
        if (b !== t.expected) fail(`${p.id}: brute "${b}" != expected "${t.expected}" on test input:\n${t.input}`);
      }
    }

    // 3. python solution
    let pyMax = 0;
    const scalingTimes: string[] = [];
    const sol = path.join(SOLUTIONS, `${p.id}.py`);
    if (!skipPython) {
      if (!existsSync(sol)) fail(`${p.id}: missing ${path.relative(ROOT, sol)}`);
      else {
        for (const [i, t] of tests.entries()) {
          const r = await run("python3", [sol], t.input, { timeoutMs: (p.timeLimitMs ?? 2000) * 3 });
          pyMax = Math.max(pyMax, r.ms);
          if (r.timedOut || r.code !== 0) {
            fail(`${p.id}: python test ${i} ${r.timedOut ? "timed out" : `exit ${r.code}`}: ${r.stderr.slice(-300)}`);
            continue;
          }
          if (normalize(r.stdout) !== normalize(t.expected)) {
            fail(`${p.id}: python test ${i} wrong answer: got "${normalize(r.stdout).slice(0, 120)}" expected "${t.expected.slice(0, 120)}"`);
          }
        }
        const limit = p.timeLimitMs ?? 2000;
        if (pyMax > limit) fail(`${p.id}: python max ${pyMax.toFixed(0)} ms exceeds time limit ${limit} ms`);
        else if (pyMax > limit * 0.5) warnings.push(`${p.id}: python max ${pyMax.toFixed(0)} ms is > 50% of the ${limit} ms limit`);
        if (p.scaling) {
          for (const n of p.scaling.sizes) {
            const input = p.scaling.generate(n);
            const r = await run("python3", [sol], input, { timeoutMs: 20000 });
            if (r.code !== 0) fail(`${p.id}: python scaling n=${n} failed: ${r.stderr.slice(-200)}`);
            scalingTimes.push(`${n}:${r.ms.toFixed(0)}ms`);
          }
        }
      }
    }
    const line = `${p.id.padEnd(30)} d${p.difficulty} tests=${String(tests.length).padStart(2)} build=${buildMs.toFixed(0).padStart(3)}ms in=${(inputBytes / 1e6).toFixed(1)}MB brute=${bruteChecks} py.max=${pyMax.toFixed(0)}ms/${p.timeLimitMs}ms scaling[${scalingTimes.join(" ")}]`;
    report.push(line);
    console.log(`  ${line}`);
  }

  // 4. starter code
  if (!skipStarters) {
    console.log("\nstarter code (compile + run on example 1 + read the largest test)…");
    const jobs: { p: CodingProblem; lang: Language }[] = [];
    for (const p of problems) for (const lang of ["python", "javascript", "cpp", "java"] as Language[]) jobs.push({ p, lang });
    await pool(jobs, Math.max(2, Math.min(8, os.cpus().length - 2)), async ({ p, lang }) => {
      const dir = await mkdtemp(path.join(os.tmpdir(), `bank-${p.id}-${lang}-`));
      try {
        const code = p.starterCode[lang];
        let cmd: string;
        let argv: string[];
        if (lang === "python") {
          await writeFile(path.join(dir, "main.py"), code);
          [cmd, argv] = ["python3", ["main.py"]];
        } else if (lang === "javascript") {
          await writeFile(path.join(dir, "main.js"), code);
          [cmd, argv] = ["node", ["main.js"]];
        } else if (lang === "cpp") {
          await writeFile(path.join(dir, "main.cpp"), code);
          const c = await run("g++", ["-O2", "-std=c++17", "-o", "main", "main.cpp"], "", { cwd: dir, timeoutMs: 120000 });
          if (c.code !== 0) {
            fail(`${p.id}: cpp starter does not compile:\n${c.stderr.slice(0, 1500)}`);
            return;
          }
          [cmd, argv] = ["./main", []];
        } else {
          await writeFile(path.join(dir, "Main.java"), code);
          const c = await run("javac", ["Main.java"], "", { cwd: dir, timeoutMs: 120000 });
          if (c.code !== 0) {
            fail(`${p.id}: java starter does not compile:\n${c.stderr.slice(0, 1500)}`);
            return;
          }
          [cmd, argv] = ["java", ["-cp", ".", "Main"]];
        }
        const ex = p.tests[0];
        const r1 = await run(cmd, argv, ex.input, { cwd: dir, timeoutMs: 10000 });
        if (r1.code !== 0 || r1.stdout.length === 0) {
          fail(`${p.id}: ${lang} starter failed on example (exit ${r1.code}): ${r1.stderr.slice(0, 500)}`);
          return;
        }
        const largest = p.tests.reduce((a, b) => (b.input.length > a.input.length ? b : a));
        const r2 = await run(cmd, argv, largest.input, { cwd: dir, timeoutMs: 20000 });
        if (r2.code !== 0) fail(`${p.id}: ${lang} starter crashed on the largest test: ${r2.stderr.slice(0, 500)}`);
        else if (r2.ms > (p.timeLimitMs ?? 2000) * 0.6)
          warnings.push(`${p.id}: ${lang} starter needs ${r2.ms.toFixed(0)} ms just to read the largest test`);
        console.log(`  ok ${p.id} ${lang} (largest-test I/O ${r2.ms.toFixed(0)} ms)`);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }

  console.log("\n── stats");
  console.log(JSON.stringify(bank.bankStats(), null, 1).replace(/\n\s*/g, " "));
  console.log("\n── coding summary");
  for (const l of report) console.log(l);
  if (warnings.length) {
    console.log(`\n── ${warnings.length} warning(s)`);
    for (const w of warnings) console.log(`  WARN ${w}`);
  }
  if (failures.length) {
    console.log(`\n── ${failures.length} FAILURE(S)`);
    for (const f of failures.slice(0, 80)) console.log(`  ${f.split("\n")[0]}`);
    process.exit(1);
  }
  console.log("\nALL CHECKS PASSED");
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
