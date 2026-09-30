import "server-only";
import { nanoid } from "nanoid";
import { z } from "zod";
import type { BugKind, CodeReviewTask, DebugCodingProblem } from "@/lib/formats";
import type { CodingProblem, Language, RunResult, StoredCodingProblem } from "@/lib/types";
import { chatJSON } from "../llm";
import { runTests } from "../runner";
import { candidateLine, errorMessage, log, type FormatContext, type Generated } from "../formats/context";
import { curatedPythonReference } from "../formats/debug-bank";
import { labsProblems } from "../formats/debug-problems";
import { changedLineCount } from "../formats/diff";
import { buildReviewTask, type ReviewDef } from "../formats/review-bank";

/*
 * Debugging & code-review generation.
 *
 * Debug variants: take a verified LABS-ONLY coding problem (formats/debug-problems.ts — never one the interview
 * engine can serve: the lab reveals the fix and runs hidden tests on demand) with a correct Python program, ask
 * the model to plant 1–2 realistic bugs, then verify in the sandbox that the buggy program still runs, passes at
 * least one test and fails at least one hidden test, with a small diff. The Python reference comes from the
 * curated debug set (or is written and verified against every test). Optionally the pair (fixed, buggy) is
 * translated to JavaScript and verified the same way. The variant is a normal StoredCodingProblem + `debug` metadata.
 *
 * Review tasks: the model writes a small pull request (before/after sources) with planted issues located by
 * anchor snippets; the diff and line numbers are computed (formats/review-bank.ts buildReviewTask).
 */

const BUG_KINDS: BugKind[] = [
  "off-by-one",
  "wrong-comparison",
  "missing-edge-case",
  "mutable-default",
  "integer-overflow",
  "wrong-variable",
  "wrong-operator",
];

const MAX_CHANGED_LINES = 6;

function stripFences(code: string): string {
  const m = code.trim().match(/^```[\w+#.-]*[ \t]*\n([\s\S]*?)\n?```\s*$/);
  return `${(m ? m[1] : code).replace(/\r\n?/g, "\n").replace(/\s+$/, "")}\n`;
}

function problemBrief(p: Pick<CodingProblem, "title" | "statement" | "inputFormat" | "outputFormat" | "constraints" | "examples">): string {
  return [
    `TITLE: ${p.title}`,
    `STATEMENT:\n${p.statement}`,
    `INPUT:\n${p.inputFormat}`,
    `OUTPUT:\n${p.outputFormat}`,
    `CONSTRAINTS: ${p.constraints.join("; ")}`,
    `EXAMPLES:\n${p.examples.map((e) => `input:\n${e.input}\noutput:\n${e.output}`).join("\n---\n")}`,
  ].join("\n\n");
}

function firstFailures(r: RunResult, max = 2): string {
  if (r.status === "compile_error" || r.status === "internal_error") return r.compileOutput ?? r.status;
  return r.tests
    .filter((t) => t.status !== "passed")
    .slice(0, max)
    .map((t) =>
      t.hidden || (t.input ?? "").length > 300
        ? `a ${t.hidden ? "hidden" : "sample"} test: ${t.status}${t.stderr ? ` (${t.stderr.slice(0, 200)})` : ""}`
        : `input:\n${t.input}\nexpected: ${t.expected}\ngot: ${t.actual}${t.stderr ? `\nstderr: ${t.stderr.slice(0, 300)}` : ""}`,
    )
    .join("\n\n");
}

// ───────────────────────────── Python references ─────────────────────────────

const refCache = ((globalThis as unknown as { __pmDebugRefs?: Map<string, string> }).__pmDebugRefs ??= new Map());

const CodeSchema = z.object({ code: z.string().describe("the complete program") });

/** A correct Python program for a coding problem, verified against every test. Null when none verifies. */
export async function pythonReferenceFor(problem: CodingProblem): Promise<string | null> {
  const known = curatedPythonReference(problem.id) ?? refCache.get(problem.id);
  if (known) return known;
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await chatJSON({
        system:
          "You are an expert competitive programmer. Write a correct, efficient Python 3 program (standard library only) that reads stdin and prints exactly the required output. Read all input with sys.stdin.read().split(). No recursion.",
        prompt: `${problemBrief(problem)}${feedback}`,
        schema: CodeSchema,
        effort: "medium",
        maxTokens: 6000,
        temperature: 0.2,
        name: "python_solution",
      });
      const code = stripFences(res.code);
      const run = await runTests({ language: "python", code, tests: problem.tests, timeLimitMs: problem.timeLimitMs, checker: problem.checker });
      if (run.passed === run.total) {
        refCache.set(problem.id, code);
        return code;
      }
      feedback = `\n\nYOUR PREVIOUS PROGRAM FAILED:\n${firstFailures(run)}\nFix it.\n\n${code}`;
    } catch (err) {
      log(`python reference for ${problem.id} failed: ${errorMessage(err)}`);
    }
  }
  return null;
}

// ───────────────────────────── planting bugs ─────────────────────────────

const PlantSchema = z.object({
  buggyCode: z.string().describe("the complete program with the bugs planted"),
  bugs: z
    .array(
      z.object({
        kind: z.enum(BUG_KINDS as [BugKind, ...BugKind[]]),
        note: z.string().describe("1–2 sentences for the candidate after they finish: what is wrong (quote the code) and the fix"),
      }),
    )
    .describe("one entry per planted bug"),
  hint: z.string().describe("one sentence nudging where to look, without naming the bug"),
});

const PLANT_SYSTEM = `You create "find and fix the bug" interview exercises by planting realistic bugs into a correct program.
Rules:
- Plant exactly the requested number of bugs. Each is a mistake a competent engineer really makes: off-by-one in a loop
  bound or index, < vs <=, the wrong variable, a missing edge case (empty input, last item never flushed, single element),
  a shared mutable default argument, integer division / rounding, a wrong initial value, 32-bit overflow (C++/Java).
- Change as little as possible: each bug touches at most 2 lines; every other line stays byte-for-byte identical.
  Don't rename anything, don't reformat, don't add or remove comments, and never add a comment that points at a bug.
- The buggy program must still run without crashing on typical input and must give the RIGHT answer on some inputs
  (ideally at least one example) and a WRONG answer on some edge or larger cases.
- notes are shown after the candidate finishes: say what is wrong, quote the code, and give the fix.`;

async function verifyBuggy(
  problem: Pick<StoredCodingProblem, "tests" | "timeLimitMs" | "checker">,
  language: Language,
  fixed: string,
  buggy: string,
): Promise<string | null> {
  const changed = changedLineCount(fixed, buggy);
  if (changed === 0) return "the buggy program is identical to the correct one";
  if (changed > MAX_CHANGED_LINES) return `${changed} lines changed — plant the bugs with at most ${MAX_CHANGED_LINES} changed lines in total`;
  const run = await runTests({ language, code: buggy, tests: problem.tests, timeLimitMs: problem.timeLimitMs, checker: problem.checker });
  if (run.status === "compile_error" || run.status === "internal_error") return `the buggy program doesn't run: ${run.compileOutput ?? run.status}`;
  if (run.passed === 0) return "the buggy program fails every test — make the bugs subtler so common cases still pass";
  if (!run.tests.some((t) => t.hidden && t.status !== "passed")) return "the buggy program passes every hidden test — the bugs must change the answer on edge or larger cases";
  return null;
}

/**
 * Plant 1–2 bugs into the problem's Python reference and verify them. The result is a normal
 * StoredCodingProblem (starterCode.python = the buggy program) with `debug` metadata.
 */
export async function plantBugs(source: StoredCodingProblem, opts: { bugCount?: 1 | 2 } = {}): Promise<Generated<DebugCodingProblem>> {
  const fixed = stripFences(source.referencePython);
  const count = opts.bugCount ?? (source.difficulty <= 2 ? 1 : 2);
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await chatJSON({
        system: PLANT_SYSTEM,
        prompt: [
          problemBrief(source),
          `CORRECT PROGRAM (Python 3):\n${fixed}`,
          `Plant exactly ${count} bug${count === 1 ? "" : "s"}.${feedback}`,
        ].join("\n\n"),
        schema: PlantSchema,
        effort: "medium",
        maxTokens: 6000,
        temperature: 0.6,
        name: "planted_bugs",
      });
      const buggy = stripFences(res.buggyCode);
      const problem = await verifyBuggy(source, "python", fixed, buggy);
      if (problem) {
        feedback = `\n\nYOUR PREVIOUS ATTEMPT WAS REJECTED: ${problem}.`;
        log(`debug variant of "${source.title}" rejected: ${problem}`);
        continue;
      }
      const bugs = res.bugs.slice(0, count);
      return {
        ok: true,
        item: {
          ...source,
          id: `gdbg_${nanoid(10)}`,
          referencePython: fixed,
          starterCode: { ...source.starterCode, python: buggy },
          hints: [res.hint.trim()],
          debug: {
            bugCount: Math.max(1, bugs.length),
            bugKinds: bugs.map((b) => b.kind),
            hint: res.hint.trim(),
            languages: ["python"],
            notes: bugs.map((b) => b.note.trim()),
            fixedCode: { python: fixed },
            sourceId: source.id,
          },
          source: "generated",
        },
      };
    } catch (err) {
      log(`planting bugs failed: ${errorMessage(err)}`);
    }
  }
  return { ok: false, message: "The new exercise didn't pass our checks. Please try again." };
}

const TranslateSchema = z.object({
  fixed: z.string().describe("the correct program, translated"),
  buggy: z.string().describe("the buggy program, translated — same bugs in the same places"),
});

/** Add a verified translation (e.g. JavaScript) of a Python debug variant. Returns the variant unchanged on failure. */
export async function translateVariant(variant: DebugCodingProblem, language: Exclude<Language, "python">): Promise<DebugCodingProblem> {
  const fixedPy = variant.debug.fixedCode.python ?? variant.referencePython;
  const buggyPy = variant.starterCode.python;
  try {
    const res = await chatJSON({
      system: `Translate two Python 3 programs to idiomatic ${language === "cpp" ? "C++17" : language === "java" ? "Java 21 (public class Main)" : "JavaScript (Node.js, read stdin with require(\"fs\").readFileSync(0, \"utf8\"))"}. Translate line by line so the two translations differ in exactly the same places as the originals, and keep every bug of the second program. No comments about the bugs.`,
      prompt: `CORRECT PROGRAM:\n${fixedPy}\n\nBUGGY PROGRAM:\n${buggyPy}`,
      schema: TranslateSchema,
      effort: "medium",
      maxTokens: 6000,
      temperature: 0.2,
      name: "translation",
    });
    const fixed = stripFences(res.fixed);
    const buggy = stripFences(res.buggy);
    const run = await runTests({ language, code: fixed, tests: variant.tests, timeLimitMs: variant.timeLimitMs, checker: variant.checker });
    if (run.passed !== run.total) {
      log(`${language} translation of "${variant.title}": the fixed program fails (${run.status})`);
      return variant;
    }
    const problem = await verifyBuggy(variant, language, fixed, buggy);
    if (problem) {
      log(`${language} translation of "${variant.title}" rejected: ${problem}`);
      return variant;
    }
    return {
      ...variant,
      starterCode: { ...variant.starterCode, [language]: buggy },
      debug: {
        ...variant.debug,
        languages: [...variant.debug.languages, language],
        fixedCode: { ...variant.debug.fixedCode, [language]: fixed },
      },
    };
  } catch (err) {
    log(`translation failed: ${errorMessage(err)}`);
    return variant;
  }
}

/** A labs problem as a StoredCodingProblem (tests materialized, no scaling) with the given Python reference. */
function storedFromLabs(problem: CodingProblem, referencePython: string): StoredCodingProblem {
  const { scaling: _s, ...rest } = problem;
  void _s;
  return { ...rest, generated: true, referencePython };
}

/**
 * Generate a debug exercise for the user: pick a labs-only problem near their level (never an interview bank
 * problem), get a verified Python reference, plant bugs, and optionally translate to `language`. ~30–90 s.
 */
export async function generateDebugTask(ctx: FormatContext, opts: { language?: Language } = {}): Promise<Generated<DebugCodingProblem>> {
  const sources = labsProblems();
  const pool = sources.filter((p) => Math.abs(p.difficulty - ctx.difficulty) <= 1);
  const candidates = (pool.length ? pool : sources).slice().sort(() => Math.random() - 0.5);
  for (const problem of candidates.slice(0, 2)) {
    const reference = await pythonReferenceFor(problem);
    if (!reference) continue;
    const planted = await plantBugs(storedFromLabs(problem, reference));
    if (!planted.ok) continue;
    const variant = opts.language && opts.language !== "python" ? await translateVariant(planted.item, opts.language) : planted.item;
    return { ok: true, item: variant };
  }
  return { ok: false, message: "Couldn't prepare a new exercise right now. Please try again." };
}

// ───────────────────────────── code review tasks ─────────────────────────────

const ReviewDraftSchema = z.object({
  title: z.string().describe("3–6 words naming the change"),
  language: z.string().describe("display name, e.g. Python, TypeScript, Go, Java, Kotlin"),
  path: z.string().describe("repository path of the changed file, e.g. api/orders.py"),
  context: z.string().describe("markdown pull-request description: what the change is for, 40–100 words, bold title first"),
  before: z.string().describe("the file before the change (empty string for a new file)"),
  after: z.string().describe("the file after the change, 25–90 lines"),
  issues: z
    .array(
      z.object({
        anchor: z.string().describe("text copied exactly from ONE line of `after` that is new or changed — where the issue is"),
        span: z.number().describe("extra lines below the anchor that belong to the issue (0–4)"),
        severity: z.enum(["high", "medium", "low"]),
        category: z.enum(["bug", "security", "performance", "reliability", "concurrency", "maintainability"]),
        title: z.string().describe("3–8 words"),
        explanation: z.string().describe("2–3 sentences: the concrete failure and the fix"),
        keywords: z.array(z.string()).describe("4–8 lowercase words or short phrases a reviewer would use for this issue"),
      }),
    )
    .describe("3–5 planted issues"),
});

const REVIEW_SYSTEM = `You write code-review exercises: a realistic pull request with problems a senior engineer should catch.
- The change is ONE file of production-style code in the candidate's stack, 25–90 lines after the change, compiling /
  running as written (imports included). It looks like a reasonable PR from a colleague — no comments hinting at problems.
- Plant 3–5 real issues of mixed severity: correctness bugs, security holes (injection, missing authorization, XSS,
  secrets), concurrency or resource problems, error handling that hides failures, performance traps (N+1 queries,
  unbounded growth). At most one low-severity maintainability issue. Each issue sits on new or changed lines.
- Each anchor is copied EXACTLY from a single line of \`after\` (it is searched for verbatim) and is unique enough to
  identify that line. Explanations name the concrete failure ("a second click charges twice") and the fix.`;

const ROLE_STACKS: Partial<Record<string, string>> = {
  frontend: "TypeScript + React (a component or hook)",
  fullstack: "TypeScript (Next.js route handler or React component) or Python",
  backend: "Python (Flask/FastAPI), Go or Java (Spring)",
  "data-engineer": "Python (a pipeline step, SQL through a DB driver)",
  "data-scientist": "Python (pandas-free data processing or an API around a model)",
  ml: "Python (training / inference service code)",
  devops: "Python or Go (a deploy script, a health checker, a small service)",
  mobile: "Kotlin (Android) or Swift (iOS)",
  security: "Python or Go (an auth or session-handling endpoint)",
};

/** Generate + validate one code-review task for the user's role. ~15–40 s. */
export async function generateReviewTask(ctx: FormatContext): Promise<Generated<CodeReviewTask>> {
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const d = await chatJSON({
        system: REVIEW_SYSTEM,
        prompt: [
          "Write ONE code-review exercise.",
          candidateLine(ctx),
          `Stack: ${ROLE_STACKS[ctx.roleId] ?? "Python, TypeScript, Go or Java — pick what fits the role"}.`,
          `Difficulty ${ctx.difficulty}/5 (higher = subtler issues).${feedback}`,
        ].join("\n"),
        schema: ReviewDraftSchema,
        effort: "medium",
        maxTokens: 8000,
        temperature: 0.7,
        name: "review_task",
      });
      const lines = d.after.split("\n").length;
      if (lines > 160 || d.before.split("\n").length > 160) throw new Error("the file is too long (keep it under 90 lines)");
      if (d.issues.length < 2) throw new Error("plant 3–5 issues");
      const def: ReviewDef = {
        id: `grev_${nanoid(10)}`,
        title: d.title.trim().slice(0, 80),
        language: d.language.trim().slice(0, 30),
        path: d.path.trim().replace(/^\/+/, "").slice(0, 120) || "change.txt",
        difficulty: ctx.difficulty,
        context: d.context,
        before: d.before.replace(/\r\n?/g, "\n"),
        after: d.after.replace(/\r\n?/g, "\n"),
        issues: d.issues.slice(0, 6).map((i) => ({ ...i, span: Math.min(4, Math.max(0, Math.round(i.span))) })),
      };
      const task = buildReviewTask(def, "generated");
      return { ok: true, item: { ...task, roleId: ctx.roleId } };
    } catch (err) {
      const msg = errorMessage(err);
      log(`review task attempt ${attempt + 1} rejected: ${msg}`);
      feedback = `\n\nYOUR PREVIOUS ATTEMPT WAS REJECTED: ${msg}. Copy anchors exactly from new or changed lines.`;
    }
  }
  return { ok: false, message: "Couldn't prepare a new review right now. Please try again." };
}
