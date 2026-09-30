import "server-only";
import { z } from "zod";
import { nanoid } from "nanoid";
import { chatJSON } from "../llm";
import { codingProblems } from "../bank";
import { TAGS } from "@/lib/tags";
import { practiceTopic, rolePreset } from "@/lib/roles";
import type { CodingProblem, Difficulty, Language, OutputChecker, StoredCodingProblem, TestCase } from "@/lib/types";
import { CODING_TOPICS, DIFFICULTY_BRIEF, FLOAT_CHECKER, codingTopic, type CodingTopic } from "./catalog";
import { candidateSummary, contextRole, pickAnchor, scenarioIdeas, type StoryAnchor } from "./context";
import { effectiveTimeLimit, floatOutputsMatch, outputsMatch } from "../runner";
import { runBatch, type ProgramRun } from "./sandbox";
import type { GenerationContext } from "./types";
import {
  canonicalTags,
  clip,
  debug,
  errorMessage,
  isNearDuplicateTitle,
  log,
  normalizeInput,
  normalizeOutput,
  pickRandom,
  secs,
  Semaphore,
  stripFences,
  tail,
  unique,
} from "./util";

/*
 * Coding problem generation.
 *
 *   draft (LLM, medium effort): statement, formats, constraints, examples, optimal, hints, follow-ups,
 *     reference solution, independent brute force, input validator, random input generator, edge cases,
 *     scaling sizes — all Python.
 *   starter code (LLM, low effort, in parallel): 4 languages.
 *   verify in the sandbox (runner):
 *     generator → random stress/medium inputs (+ determinism) and scaling inputs (fixed-seed wrapper);
 *     validator on every input (examples, edge cases, generated); reference on every input (+ determinism,
 *     timing, runtime growth); brute force on small inputs must agree with the reference;
 *     example outputs must equal the reference. One LLM repair round with the exact failures.
 *   starters must compile and run cleanly on the examples + edge cases (one fix round per language).
 *   Expected outputs of all tests are COMPUTED by the reference — never typed by the LLM.
 *
 * Topics flagged `implementation` (ML from scratch, text processing) have no slower brute force: the
 * "brute force" is an independent naive implementation and the naive-must-time-out rule is skipped.
 * Topics flagged `float` print real numbers; every comparison (examples, reference vs naive, the runner at
 * submit time via `problem.checker`) then uses the tolerance checker instead of exact equality.
 */

const COMPLEXITIES = ["O(1)", "O(log n)", "O(n)", "O(n log n)", "O(n^2)", "O(n^3)", "O(2^n)"] as const;
const LANGS: Language[] = ["python", "javascript", "cpp", "java"];

/** Upper bound for a stored test input (tests live in SQLite JSON and in interview items). */
const MAX_TEST_INPUT_CHARS = 1_000_000;
/** Coding problems are language-agnostic: language tags never describe them. */
const LANGUAGE_TAGS = new Set(["python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "kotlin", "swift", "csharp", "php", "ruby"]);
/** Scaling inputs are generated at evaluation time, not stored; the runner's benchmark takes up to 8 MB each. */
const MAX_SCALING_INPUT_BYTES = 8 * 1024 * 1024;
const MAX_TIME_LIMIT_MS = 4000;
/** Stress inputs for the brute-force cross-check (n, seed). */
const STRESS_PAIRS: [number, number][] = [
  [2, 101],
  [3, 102],
  [4, 103],
  [5, 104],
  [6, 105],
  [7, 106],
  [8, 107],
  [10, 108],
  [12, 109],
];
const MEDIUM_PAIRS: [number, number][] = [
  [30, 201],
  [120, 202],
  [500, 203],
];
const SCALING_SEED = 424242;

// ───────────────────────────── schemas ─────────────────────────────

const ExampleSchema = z.object({
  input: z.string().describe("exact stdin, newline-separated lines"),
  output: z.string().describe("exact stdout the reference prints for this input"),
  explanation: z.string().describe("1–3 sentences walking through why this is the answer"),
});

const SpecSchema = z.object({
  title: z.string().describe("original, 2–5 words, Title Case; no LeetCode names"),
  statement: z
    .string()
    .describe(
      "markdown, 120–280 words: 1–3 sentences of story in the candidate's domain, then the precise task. No input/output format, constraints or examples here.",
    ),
  inputFormat: z.string().describe("markdown: exactly what each line of stdin contains, variables in `backticks`"),
  outputFormat: z.string().describe("markdown: exactly what to print, including special cases"),
  constraints: z.array(z.string()).describe("one bullet per constraint, e.g. `1 ≤ n ≤ 2·10^5`"),
  optimal: z.object({
    time: z.enum(COMPLEXITIES).describe("optimal time complexity in terms of the main size parameter n"),
    space: z.string().describe("e.g. O(n)"),
    approach: z.string().describe("2–4 sentences: the key insight and the algorithm"),
  }),
  referencePython: z.string().describe("correct, optimal Python 3 solution: stdin → stdout"),
  bruteForcePython: z.string().describe("independent, obviously-correct slow Python 3 solution for small inputs"),
  examples: z.array(ExampleSchema).describe("2–3 small examples"),
  edgeCaseInputs: z.array(z.string()).describe("4–6 small tricky valid inputs, each an exact stdin string"),
  inputValidatorPython: z.string().describe("Python 3: asserts the exact format and every constraint of stdin"),
  randomInputGeneratorPython: z
    .string()
    .describe("Python 3: reads `n seed`, prints ONE valid random input of size about n (deterministic for the seed)"),
  scalingSizes: z.array(z.number()).describe("4–5 increasing n values for runtime-vs-n measurement"),
  timeLimitMs: z.number().describe("per-test time limit in ms (1000–3000)"),
  hints: z.array(z.string()).describe("2–3 progressive hints, none gives away the full solution"),
  followUps: z.array(z.string()).describe("3–5 interviewer follow-up questions"),
  topics: z.array(z.string()).describe("1–3 lowercase ALGORITHMIC topics only, e.g. sliding window, hashing (no domain words)"),
  tags: z.array(z.string()).describe("3–6 tags from the allowed list: the algorithmic ones plus domain ones that fit; no language tags"),
});
export type Spec = z.infer<typeof SpecSchema>;

const PatchSchema = z.object({
  diagnosis: z.string().describe("what was wrong and which parts you are changing (2–4 sentences)"),
  statement: z.string().optional(),
  inputFormat: z.string().optional(),
  outputFormat: z.string().optional(),
  constraints: z.array(z.string()).optional(),
  optimal: SpecSchema.shape.optimal.optional(),
  referencePython: z.string().optional(),
  bruteForcePython: z.string().optional(),
  examples: z.array(ExampleSchema).optional(),
  edgeCaseInputs: z.array(z.string()).optional(),
  inputValidatorPython: z.string().optional(),
  randomInputGeneratorPython: z.string().optional(),
  scalingSizes: z.array(z.number()).optional(),
  timeLimitMs: z.number().optional(),
  hints: z.array(z.string()).optional(),
  followUps: z.array(z.string()).optional(),
});
type Patch = z.infer<typeof PatchSchema>;

const StarterSchema = z.object({
  functionName: z.string(),
  python: z.string(),
  javascript: z.string(),
  cpp: z.string(),
  java: z.string(),
});

const FixSchema = z.object({ code: z.string().describe("the complete corrected program") });

// ───────────────────────────── prompts ─────────────────────────────

const SETTER_SYSTEM = `You are a senior problem setter for a hiring platform's online assessments (HackerRank / Codility quality).
You write ORIGINAL coding problems whose story comes from the candidate's own work, while the algorithmic core is crisp,
unambiguous and fully specified. Everything you write is executed in a sandbox: your reference solution COMPUTES the
expected outputs, an independent brute force cross-checks it on many small random inputs, your validator checks every
test input, and your generator produces the hidden tests. Any inconsistency and the problem is thrown away — so be exact.

STATEMENT
- Markdown, 120–280 words. Open with 1–3 sentences of story set in the candidate's world (second person where natural:
  "Your CartFlow checkout service…"), then define the task precisely: every term, every quantity, exactly what to compute,
  and what to print in every case (e.g. "print -1 if it is impossible").
- The correct output must be UNIQUE for every valid input: never "print any valid answer". Specify tie-breaks.
  No floating-point output unless the TARGET section explicitly allows real-valued output: use integers or exact
  strings (if a ratio is natural, ask for it as a reduced fraction p/q, modulo, rounded down, or as a count).
- Do NOT put the input format, output format, constraints or examples in the statement — they are shown separately.
  No headings. Inline \`code\`, **bold** and short lists are fine.
- Use the same variable names as the input format (n, k, a_1 … a_n). Never name the technique that solves it or hint at the complexity.
- Every sentence is final: no self-corrections, no "… except", no contradicting or retracting an earlier rule. Re-read it
  as the candidate would: each rule must have exactly one reading.

INPUT / OUTPUT
- Input is whitespace-separated tokens on stdin: first line has the sizes (n, m, k, …), then the data lines.
  Strings are single tokens (no spaces). No empty lines and no empty arrays: every count is ≥ 1.
- Output is one line (an integer, a word, or space-separated integers) or exactly the number of lines stated.
- Give ranges for every value. Keep every value and every intermediate answer below 2^53 (JavaScript-safe); say
  "use 64-bit integers" when sums can exceed 2^31 − 1, or ask for the answer modulo 10^9 + 7.

CONSTRAINTS
- Size them so the optimal solution in Python runs well under a second on the largest input, while the naive approach
  (usually O(n^2)) times out: e.g. n ≤ 2·10^5 for O(n) / O(n log n), n ≤ 5000 for an O(n^2) DP, n ≤ 18 for 2^n.
  Difficulty 1–2 may use smaller limits (n ≤ 10^5). Keep the maximum n ≤ 2·10^5 and the largest input under ~2 MB
  (hidden tests are stored).

EXAMPLES: 2–3 small ones (n ≤ 8) that illustrate the rules, including one non-trivial case. The output must be EXACTLY
what your reference prints. Each has a short explanation that walks through the answer.

CODE — Python 3, standard library only, read all input with sys.stdin.read().split() (never open(0) or input() loops),
no recursion (use explicit stacks), no randomness in solutions:
- referencePython: correct and optimal (matches optimal.time); prints exactly per the output format.
- bruteForcePython: the most direct, obviously-correct method (exhaustive search, direct simulation, trying every
  option). Written independently of the reference — a different method, not a copy. Only run on inputs with n ≤ 12.
- inputValidatorPython: parses stdin and uses assert statements to check the exact token structure, EVERY constraint
  (counts, ranges, distinctness, graph/tree validity, string alphabets…) and that no extra tokens remain.
- randomInputGeneratorPython: reads two integers "n seed" from stdin, uses random.Random(seed) only, prints ONE valid
  input whose main size is about n, clamped to the constraints. Every other size parameter (m edges, q queries, k…)
  scales with n. It must satisfy every constraint (the validator checks it). For small n make collisions, duplicates,
  ties and boundary situations likely (e.g. shrink the value range when n is small) so it exercises tricky cases.
  Must run in O(n log n) or better for n up to the maximum.
- edgeCaseInputs: 4–6 SMALL tricky inputs as exact stdin strings (minimum sizes, all-equal values, sorted / reverse
  sorted, impossible or zero answers, extreme values). Each must satisfy all constraints.
- scalingSizes: 4–5 increasing n for runtime-vs-n measurement, roughly doubling, the largest at (or near) the maximum n,
  e.g. [12500, 25000, 50000, 100000, 200000]. The reference must take roughly 50–500 ms on the largest.
- timeLimitMs: per-test limit, 1000–3000.
For difficulty 3+, the verifier also runs your brute force on the largest test: if it finishes within the time limit the
problem is rejected, so size the maximum n accordingly (implementation problems are exempt — see their TARGET notes).

Follow-ups probe complexity, scale, streaming, trade-offs and variations in the candidate's domain.`;

function styleReference(difficulty: Difficulty, preferTags: string[] = []): { spec: string; starter: string } | null {
  try {
    if (codingProblems.length === 0) return null;
    const prefer = new Set(preferTags);
    const overlap = (tags: string[]) => tags.filter((t) => prefer.has(t)).length;
    const p = [...codingProblems].sort(
      (a, b) => overlap(b.tags) - overlap(a.tags) || Math.abs(a.difficulty - difficulty) - Math.abs(b.difficulty - difficulty),
    )[0];
    const spec = JSON.stringify(
      {
        title: p.title,
        statement: p.statement.trim(),
        inputFormat: p.inputFormat.trim(),
        outputFormat: p.outputFormat.trim(),
        constraints: p.constraints,
        examples: p.examples.slice(0, 2),
        optimal: p.optimal,
      },
      null,
      1,
    );
    const starter = `Python:\n\`\`\`python\n${p.starterCode.python.trim()}\n\`\`\`\nJava:\n\`\`\`java\n${p.starterCode.java.trim()}\n\`\`\``;
    return { spec, starter };
  } catch {
    return null;
  }
}

/** Topic-specific rules for the setter (implementation-style cross-check, real-valued output, from scratch). */
function topicNotes(topic: CodingTopic): string[] {
  const notes: string[] = [];
  if (topic.specialized) {
    notes.push(
      `- From scratch: the reference uses only the Python standard library (math, fractions, collections, heapq) — never numpy,`,
      `  pandas or scikit-learn — and the statement never suggests a library. Candidates write it in any of four languages.`,
    );
  }
  if (topic.implementation) {
    notes.push(
      `- Implementation problem: bruteForcePython is an INDEPENDENT NAIVE IMPLEMENTATION — the most literal translation of`,
      `  the definitions (recompute everything from scratch at every step, loop over all pairs, no clever data structures),`,
      `  written separately from the reference. It does not have to be slower and is not required to time out; size the`,
      `  constraints so the reference takes about 50–500 ms on the largest input.`,
    );
  }
  if (topic.float) {
    notes.push(
      `- REAL-VALUED OUTPUT IS ALLOWED for this problem (this overrides the no-floating-point rule): print every real number`,
      `  with exactly 6 digits after the decimal point (Python f"{x:.6f}"), space-separated as the output format states, and`,
      `  say in the output format that answers within an absolute or relative error of 1e-5 are accepted. Counts, indices and`,
      `  labels are still printed as integers. Keep it well-conditioned: inputs are small integers or decimals with at most 3`,
      `  digits after the point, every intermediate and printed value stays below 10^6 in magnitude, use numerically stable`,
      `  formulas (subtract the maximum before exp), and fix every parameter (initial weights, learning rate, number of steps).`,
    );
  } else if (topic.specialized) {
    notes.push(`- Exact output only: integers, labels, or reduced fractions written p/q (define 0/0 explicitly) — no floating point.`);
  }
  return notes;
}

function draftPrompt(ctx: GenerationContext, t: CodingTarget): string {
  const style = styleReference(ctx.difficulty, t.topic.specialized ? t.topic.tags : []);
  const roleLabel = ctx.targetRole?.trim() || rolePreset(contextRole(ctx)).label;
  const story = t.anchor
    ? `Set the story inside the candidate's own work — ${t.anchor.text}\nUse the ${t.anchor.kind === "project" ? "project" : "company"} name where natural.`
    : `Set the story in a realistic scenario from the day-to-day work of a ${roleLabel} (not in the candidate's own projects).`;
  const avoid = ctx.avoidTitles.slice(0, 30);
  const notes = topicNotes(t.topic);
  return [
    `Write ONE original coding problem for this candidate.`,
    ``,
    `TARGET`,
    `- Difficulty ${ctx.difficulty}/5: ${DIFFICULTY_BRIEF[ctx.difficulty]}`,
    `- Algorithmic core: ${t.topic.brief}`,
    ...notes,
    ``,
    `CANDIDATE`,
    candidateSummary(ctx),
    ``,
    `STORY`,
    story,
    `Scenario ideas that fit this candidate (pick one that suits the algorithmic core, or invent a better one): ${t.scenarios.join("; ")}.`,
    `The story must motivate the task, never blur it: after the story, the rules are exact.`,
    ...(avoid.length ? [``, `AVOID — the candidate has already seen these; do not reuse their titles or core ideas: ${avoid.join(" | ")}`] : []),
    ``,
    `ALLOWED TAGS (use 3–6: the algorithmic ones plus the domain ones that fit the story; never language names): ${TAGS.join(", ")}`,
    ...(style
      ? [
          ``,
          `STYLE REFERENCE — a problem from our curated bank. Match its tone, precision and formatting; do NOT reuse its idea:`,
          style.spec,
        ]
      : []),
  ].join("\n");
}

function starterPrompt(spec: Spec, difficulty: Difficulty, topic: CodingTopic): string {
  const style = styleReference(difficulty, topic.specialized ? topic.tags : []);
  const ex = spec.examples[0];
  return [
    `Write starter code for this coding problem in Python 3, JavaScript (Node.js 20), C++17 and Java 21.`,
    ``,
    `TITLE: ${spec.title}`,
    `INPUT FORMAT:\n${spec.inputFormat}`,
    `OUTPUT FORMAT:\n${spec.outputFormat}`,
    `CONSTRAINTS:\n${spec.constraints.map((c) => `- ${c}`).join("\n")}`,
    ex ? `EXAMPLE INPUT:\n${ex.input}\nEXAMPLE OUTPUT:\n${ex.output}` : ``,
    ``,
    `RULES`,
    `- Each program is COMPLETE and runnable: it reads the whole input from stdin exactly as described, calls a function`,
    `  \`solve(...)\` (same name and parameter order in all four languages, parameter names as in the input format) with`,
    `  naturally typed arguments, and prints the returned value exactly as the output format requires.`,
    `- \`solve\` contains only a one-line comment like "Write your solution here" and returns a placeholder of the right`,
    `  type (0, -1, "", an empty list/vector/array). No solution logic and no hints.`,
    `- Parse tokens, not lines, so any whitespace layout works: Python \`data = sys.stdin.read().split()\`; JavaScript`,
    `  \`require("fs").readFileSync(0, "utf8").split(/\\s+/).filter(Boolean)\`; C++ \`cin >>\` with`,
    `  \`ios::sync_with_stdio(false)\`; Java a small fast whitespace tokenizer over System.in inside \`public class Main\``,
    `  (no package declaration). Never use Scanner.`,
    `- Use 64-bit integers (long long / long) when values or results may exceed 2^31 − 1. JavaScript numbers are fine.`,
    `- If the output is a list, print it space-separated on one line unless the output format says otherwise.`,
    ...(topic.float
      ? [
          `- Real-valued results are printed with exactly 6 digits after the decimal point: Python f"{x:.6f}", JavaScript`,
          `  x.toFixed(6), C++ \`cout << fixed << setprecision(6)\`, Java String.format(Locale.ROOT, "%.6f", x). Use double`,
          `  everywhere; the placeholder returns 0.0 or an empty list of doubles.`,
        ]
      : []),
    ...(topic.specialized ? [`- Standard library only (no numpy or other packages); the candidate implements everything.`] : []),
    `- Idiomatic, short and clean; include the needed imports/headers.`,
    `- Each field holds raw source code only — no markdown fences, no commentary.`,
    ...(style ? [``, `STYLE REFERENCE (another problem's starters — follow the structure, not the content):`, style.starter] : []),
  ].join("\n");
}

// ───────────────────────────── target selection ─────────────────────────────

interface CodingTarget {
  topic: CodingTopic;
  anchor: StoryAnchor | null;
  scenarios: string[];
}

const topicMemory = ((globalThis as unknown as { __pmGenTopics?: Map<string, string[]> }).__pmGenTopics ??= new Map<string, string[]>());

/** In practice (a topic is set) only some problems are set in the candidate's own projects. */
const PRACTICE_ANCHOR_CHANCE = 0.35;

function weightedPick<T>(items: { item: T; w: number }[]): T | null {
  const total = items.reduce((a, x) => a + Math.max(0, x.w), 0);
  if (total <= 0) return null;
  let r = Math.random() * total;
  for (const x of items) {
    r -= Math.max(0, x.w);
    if (r <= 0 && x.w > 0) return x.item;
  }
  return items.filter((x) => x.w > 0).pop()?.item ?? null;
}

/**
 * Catalog topics a context may draw from: a catalog id or a practice topic's codingTopics (ctx.topic)
 * restricts the choice; otherwise every topic, with role-specific ones only when the role weights them.
 */
function topicChoices(ctx: GenerationContext): { topics: CodingTopic[]; restricted: boolean } {
  const direct = codingTopic(ctx.topic);
  if (direct) return { topics: [direct], restricted: true };
  const practice = ctx.topic ? practiceTopic(ctx.topic) : null;
  const fromPractice = (practice?.codingTopics ?? []).map((id) => codingTopic(id)).filter((t): t is CodingTopic => t !== null);
  if (fromPractice.length) return { topics: fromPractice, restricted: true };
  return { topics: CODING_TOPICS, restricted: false };
}

export function pickTarget(ctx: GenerationContext): CodingTarget {
  const recent = new Set(topicMemory.get(ctx.userId) ?? []);
  const { topics, restricted } = topicChoices(ctx);
  const byDifficulty = topics.filter((t) => t.difficulties.includes(ctx.difficulty));
  // a chosen practice topic wins over the difficulty fit (the difficulty brief still applies)
  const fits = byDifficulty.length ? byDifficulty : topics;
  const fresh = fits.filter((t) => !recent.has(t.id));
  const pool = fresh.length ? fresh : fits;
  const focus = new Set(ctx.focusTags);
  const roleWeights = rolePreset(contextRole(ctx)).codingTopics;
  const weight = (t: CodingTopic) => {
    const role = roleWeights[t.id] ?? (t.specialized && !restricted ? 0 : 1);
    return role * (2 + 3 * Math.min(2, t.tags.filter((tag) => focus.has(tag)).length));
  };
  const topic =
    weightedPick(pool.map((t) => ({ item: t, w: weight(t) }))) ??
    pickRandom(pool.filter((t) => !t.specialized).length ? pool.filter((t) => !t.specialized) : pool);
  topicMemory.set(ctx.userId, [topic.id, ...(topicMemory.get(ctx.userId) ?? [])].slice(0, 6));
  const useResume = Boolean(ctx.anchor?.trim()) || !ctx.topic || Math.random() < PRACTICE_ANCHOR_CHANCE;
  const anchor = useResume ? pickAnchor(ctx, "coding", { skills: false }) : null;
  return { topic, anchor, scenarios: scenarioIdeas(ctx, anchor, 5, topic.tags) };
}

// ───────────────────────────── spec hygiene ─────────────────────────────

function sanitize(spec: Spec): Spec {
  const examples = spec.examples
    .filter((e) => e.input.trim() && e.output.trim())
    .map((e) => ({ input: normalizeInput(e.input), output: normalizeOutput(e.output), explanation: e.explanation.trim() }))
    .slice(0, 3);
  const exInputs = new Set(examples.map((e) => e.input));
  const edges = unique(spec.edgeCaseInputs.filter((s) => s.trim()).map(normalizeInput))
    .filter((s) => !exInputs.has(s))
    .slice(0, 7);
  const sizes = unique(spec.scalingSizes.map((n) => Math.floor(n)).filter((n) => Number.isFinite(n) && n >= 2))
    .sort((a, b) => a - b)
    .slice(-6);
  return {
    ...spec,
    referencePython: stripFences(spec.referencePython),
    bruteForcePython: stripFences(spec.bruteForcePython),
    inputValidatorPython: stripFences(spec.inputValidatorPython),
    randomInputGeneratorPython: stripFences(spec.randomInputGeneratorPython),
    title: spec.title.trim().replace(/^["']|["']$/g, ""),
    statement: spec.statement.trim(),
    inputFormat: spec.inputFormat.trim(),
    outputFormat: spec.outputFormat.trim(),
    constraints: spec.constraints.map((c) => c.trim()).filter(Boolean),
    examples,
    edgeCaseInputs: edges,
    scalingSizes: sizes,
    timeLimitMs: Math.min(MAX_TIME_LIMIT_MS, Math.max(1000, Math.round(spec.timeLimitMs || 2000))),
    hints: spec.hints.map((h) => h.trim()).filter(Boolean).slice(0, 3),
    followUps: spec.followUps.map((f) => f.trim()).filter(Boolean).slice(0, 5),
  };
}

function structuralProblems(spec: Spec): string[] {
  const out: string[] = [];
  if (spec.examples.length < 2) out.push(`Need 2–3 examples with non-empty input and output (got ${spec.examples.length}).`);
  if (spec.edgeCaseInputs.length < 3) out.push(`Need 4–6 edge-case inputs distinct from the examples (got ${spec.edgeCaseInputs.length}).`);
  if (spec.scalingSizes.length < 3) out.push(`Need 4–5 distinct increasing scaling sizes (got ${spec.scalingSizes.join(", ") || "none"}).`);
  if (spec.statement.length < 150) out.push("The statement is too short to be precise.");
  for (const [k, v] of [
    ["referencePython", spec.referencePython],
    ["bruteForcePython", spec.bruteForcePython],
    ["inputValidatorPython", spec.inputValidatorPython],
    ["randomInputGeneratorPython", spec.randomInputGeneratorPython],
  ] as const) {
    if (v.trim().length < 20) out.push(`${k} is missing.`);
  }
  return out;
}

/** Wrap the `n seed` generator into a program that reads only `n` (fixed seed) — used for scaling. */
export function scalingProgram(generatorPython: string): string {
  const body = generatorPython
    .split("\n")
    .filter((l) => !/^\s*from\s+__future__\s+import/.test(l))
    .join("\n");
  return [
    "import io as _pm_io, sys as _pm_sys",
    "_pm_tokens = _pm_sys.stdin.read().split()",
    "_pm_n = int(_pm_tokens[0]) if _pm_tokens else 1000",
    `_pm_sys.stdin = _pm_io.TextIOWrapper(_pm_io.BytesIO(("%d ${SCALING_SEED}\\n" % _pm_n).encode()))`,
    "# ---- input generator ----",
    body,
  ].join("\n");
}

// ───────────────────────────── verification ─────────────────────────────

interface Verified {
  tests: TestCase[];
  exampleOutputs: string[];
  /** examples whose typed output was wrong (reference and brute force agree on another) */
  correctedExamples: number[];
  validEdges: string[];
  scalingSizes: number[];
  timeLimitMs: number;
  stats: {
    stressAgree: number;
    bruteTimeouts: number;
    droppedEdges: number;
    refMaxMs: number;
    refMaxN: number;
    slope: number | null;
    bruteWithinLimit: boolean | null;
    counts: { examples: number; edges: number; random: number; large: number };
  };
}

type Verification = { ok: true; data: Verified } | { ok: false; failures: string[] };

const EXPONENT: Record<(typeof COMPLEXITIES)[number], number> = {
  "O(1)": 0,
  "O(log n)": 0.2,
  "O(n)": 1,
  "O(n log n)": 1.1,
  "O(n^2)": 2,
  "O(n^3)": 3,
  "O(2^n)": 99,
};

function firstBad(runs: ProgramRun[]): number {
  return runs.findIndex((r) => r.status !== "ok");
}

function describeRun(r: ProgramRun): string {
  if (r.status === "timeout") return `timed out after ${r.timeMs} ms`;
  if (r.status === "error") return `crashed: ${tail(r.stderr) || "(no stderr)"}`;
  return `printed ${JSON.stringify(clip(r.stdout, 200))}`;
}

/** log-log slope of (n, ms) samples; null when too few meaningful points. */
function growthSlope(samples: { n: number; ms: number }[], baseMs: number): number | null {
  const pts = samples.map((s) => ({ x: Math.log(s.n), y: Math.log(Math.max(1, s.ms - baseMs)) })).filter((_, i) => samples[i].ms - baseMs >= 8);
  if (pts.length < 3) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  let num = 0;
  let den = 0;
  for (const p of pts) {
    num += (p.x - mx) * (p.y - my);
    den += (p.x - mx) ** 2;
  }
  return den > 0 ? num / den : null;
}

export async function verifySpec(
  spec: Spec,
  opts: {
    afterRepair: boolean;
    difficulty: Difficulty;
    /** output comparison of the problem (float topics); default exact */
    checker?: OutputChecker;
    /** implementation-style topic: the brute force is a naive implementation, never expected to time out */
    implementation?: boolean;
  },
): Promise<Verification> {
  const failures = structuralProblems(spec);
  if (failures.length) return { ok: false, failures };
  const same = (a: string, b: string) => (opts.checker ? outputsMatch(a, b, opts.checker) : a === b);

  // 1 ─ generated inputs: stress + medium (raw generator, with a determinism duplicate) and scaling (wrapped).
  const genPairs = [...STRESS_PAIRS, ...MEDIUM_PAIRS];
  const dupGen = genPairs.length - 1; // re-run the last medium pair
  const sizes = spec.scalingSizes;
  const [gen, scal] = await Promise.all([
    runBatch("python", spec.randomInputGeneratorPython, [...genPairs, genPairs[dupGen]].map(([n, s]) => `${n} ${s}\n`), 6000),
    runBatch("python", scalingProgram(spec.randomInputGeneratorPython), [...sizes, sizes[0]].map((n) => `${n}\n`), 8000, {
      maxOutputBytes: MAX_SCALING_INPUT_BYTES,
    }),
  ]);

  const badGen = firstBad(gen.runs);
  if (badGen < 0 && gen.runs.some((r) => r.truncated)) failures.push("randomInputGeneratorPython printed more than 1 MB for a small n.");
  if (badGen >= 0) {
    const [n, s] = [...genPairs, genPairs[dupGen]][badGen];
    return { ok: false, failures: [`randomInputGeneratorPython with stdin "${n} ${s}" ${describeRun(gen.runs[badGen])}`] };
  }
  if (gen.runs.some((r) => !r.stdout.trim())) failures.push("randomInputGeneratorPython printed nothing for some (n, seed).");
  if (gen.runs[genPairs.length].stdout !== gen.runs[dupGen].stdout) {
    failures.push("randomInputGeneratorPython is not deterministic: the same `n seed` produced different inputs. Use random.Random(seed) only.");
  }
  const stressInputs = unique(gen.runs.slice(0, STRESS_PAIRS.length).map((r) => normalizeInput(r.stdout)));
  const mediumInputs = unique(gen.runs.slice(STRESS_PAIRS.length, genPairs.length).map((r) => normalizeInput(r.stdout)));

  const scalingOk: { n: number; input: string }[] = [];
  const scalingProblems: string[] = [];
  sizes.forEach((n, i) => {
    const r = scal.runs[i];
    if (r.status !== "ok" || !r.stdout.trim()) scalingProblems.push(`n=${n}: ${describeRun(r)}`);
    else if (r.truncated) scalingProblems.push(`n=${n}: the input is larger than ${MAX_SCALING_INPUT_BYTES >> 20} MB`);
    else if (r.timeMs > 4000) scalingProblems.push(`n=${n}: generating the input took ${r.timeMs} ms (too slow)`);
    else scalingOk.push({ n, input: normalizeInput(r.stdout) });
  });
  if (scal.runs[sizes.length]?.stdout !== scal.runs[0]?.stdout) failures.push("The input generator is not deterministic for a fixed seed.");
  if (scalingOk.length < 3) {
    failures.push(`Scaling inputs failed for too many sizes (${scalingProblems.join("; ")}).`);
  }
  if (failures.length) return { ok: false, failures };

  // Large hidden tests must fit the storage cap. When the scaling inputs near the maximum are too big,
  // generate one more at the largest size that fits (estimated from bytes per n).
  const fitting = scalingOk.filter((s) => s.input.length <= MAX_TEST_INPUT_CHARS);
  const fitted: { n: number; input: string }[] = [];
  const topN = scalingOk[scalingOk.length - 1].n;
  const bestFitN = fitting.length ? fitting[fitting.length - 1].n : 0;
  if (bestFitN < topN / 2) {
    const first = scalingOk[0];
    const nFit = Math.floor((MAX_TEST_INPUT_CHARS * 0.8 * first.n) / Math.max(1, first.input.length));
    if (nFit > bestFitN * 1.3) {
      const r = await runBatch("python", scalingProgram(spec.randomInputGeneratorPython), [`${nFit}\n`], 8000, {
        maxOutputBytes: MAX_SCALING_INPUT_BYTES,
      });
      const run = r.runs[0];
      const input = run?.status === "ok" && !run.truncated && run.stdout.trim() ? normalizeInput(run.stdout) : null;
      if (input && input.length <= MAX_TEST_INPUT_CHARS) fitted.push({ n: nFit, input });
    }
  }
  const large = [...fitting, ...fitted].sort((a, b) => a.n - b.n).slice(-2);
  if (large.length === 0) {
    return {
      ok: false,
      failures: [`Every large input is over ${MAX_TEST_INPUT_CHARS / 1e6} MB. Keep the maximum n (and value lengths) such that the largest input stays under about 1 MB.`],
    };
  }

  // 2 ─ validator, reference and brute force, all in parallel.
  const exInputs = spec.examples.map((e) => e.input);
  const edges = spec.edgeCaseInputs;
  const scalingInputs = scalingOk.map((s) => s.input);
  const fittedInputs = fitted.map((f) => f.input);
  const all = [...exInputs, ...edges, ...stressInputs, ...mediumInputs, ...scalingInputs, ...fittedInputs];
  const idx = {
    ex: 0,
    edge: exInputs.length,
    stress: exInputs.length + edges.length,
    medium: exInputs.length + edges.length + stressInputs.length,
    scaling: exInputs.length + edges.length + stressInputs.length + mediumInputs.length,
    fitted: exInputs.length + edges.length + stressInputs.length + mediumInputs.length + scalingInputs.length,
  };
  const largeIdx = large.map((l) => all.indexOf(l.input, idx.scaling));
  const refInputs = [...all, mediumInputs[mediumInputs.length - 1] ?? stressInputs[0]];
  const bruteInputs = [...exInputs, ...edges, ...stressInputs];
  const largestTestable = large[large.length - 1];

  const [val, ref, brute, bruteLarge] = await Promise.all([
    runBatch("python", spec.inputValidatorPython, all, 8000),
    runBatch("python", spec.referencePython, refInputs, 10_000),
    runBatch("python", spec.bruteForcePython, bruteInputs, 4000),
    largestTestable && !opts.implementation
      ? runBatch("python", spec.bruteForcePython, [largestTestable.input], effectiveTimeLimit("python", spec.timeLimitMs)).catch(() => null)
      : Promise.resolve(null),
  ]);

  // validator
  const valid = val.runs.map((r) => r.status === "ok");
  if (valid.every((v) => !v)) {
    return { ok: false, failures: [`inputValidatorPython rejects every input, including the examples: ${describeRun(val.runs[0])}`] };
  }
  exInputs.forEach((inp, i) => {
    if (!valid[idx.ex + i]) failures.push(`Example ${i + 1} input ${JSON.stringify(clip(inp, 200))} is rejected by inputValidatorPython: ${tail(val.runs[idx.ex + i].stderr)}`);
  });
  const genChecks: [string, number, number][] = [
    ["random stress input", idx.stress, stressInputs.length],
    ["random medium input", idx.medium, mediumInputs.length],
    ["scaling input", idx.scaling, scalingInputs.length],
    ["large input", idx.fitted, fittedInputs.length],
  ];
  for (const [label, start, count] of genChecks) {
    for (let i = 0; i < count; i++) {
      if (!valid[start + i]) {
        failures.push(
          `A generated ${label} ${JSON.stringify(clip(all[start + i], 160))} is rejected by inputValidatorPython (${tail(val.runs[start + i].stderr, 3, 300)}) — the generator or the validator disagrees with the constraints.`,
        );
        break;
      }
    }
  }
  const validEdges = edges.filter((_, i) => valid[idx.edge + i]);
  const droppedEdges = edges.length - validEdges.length;
  if (droppedEdges > 0) {
    debug(`dropped ${droppedEdges} invalid edge case(s): ${edges.filter((_, i) => !valid[idx.edge + i]).map((e) => JSON.stringify(clip(e, 60))).join(", ")}`);
  }
  if (validEdges.length < 2) failures.push(`Only ${validEdges.length} edge-case input(s) pass inputValidatorPython; edge cases must satisfy the constraints.`);

  // reference
  const refOut = ref.runs.map((r) => normalizeOutput(r.stdout));
  const refBroken = all.findIndex((_, i) => valid[i] && (ref.runs[i].status !== "ok" || !refOut[i]));
  if (refBroken >= 0) {
    failures.push(`referencePython on input ${JSON.stringify(clip(all[refBroken], 200))} ${ref.runs[refBroken].status === "ok" ? "printed nothing" : describeRun(ref.runs[refBroken])}.`);
  }
  if (refOut[refOut.length - 1] !== refOut[idx.medium + mediumInputs.length - 1]) {
    failures.push("referencePython is not deterministic: two runs on the same input printed different outputs.");
  }
  const bruteOut = brute.runs.map((r) => normalizeOutput(r.stdout));
  // An example whose typed output disagrees with the reference AND the independent brute force (which agree
  // with each other) is an arithmetic slip in the example: it is corrected (and its explanation rewritten)
  // when few examples are affected; otherwise the disagreement goes to the repair round.
  const wrongExamples: { i: number; msg: string; correctable: boolean }[] = [];
  spec.examples.forEach((ex, i) => {
    if (ref.runs[idx.ex + i].status === "ok" && !same(refOut[idx.ex + i], ex.output)) {
      const b = brute.runs[i];
      const bruteAgrees = b?.status === "ok" && same(bruteOut[i], refOut[idx.ex + i]);
      const bruteSays = b?.status === "ok" ? `; the brute force printed ${JSON.stringify(clip(bruteOut[i], 200))}` : "";
      wrongExamples.push({
        i,
        correctable: bruteAgrees,
        msg: `Example ${i + 1}: the stated output is ${JSON.stringify(clip(ex.output, 200))} but referencePython printed ${JSON.stringify(clip(refOut[idx.ex + i], 200))}${bruteSays}. Input: ${JSON.stringify(clip(ex.input, 200))}`,
      });
    }
  });
  // real-valued examples are rarely typed exactly: any count is corrected when the naive implementation agrees
  const maxCorrectable = opts.checker?.kind === "float"
    ? spec.examples.length
    : opts.afterRepair
      ? spec.examples.length - 1
      : Math.floor(spec.examples.length / 2);
  const correctedExamples: number[] = [];
  if (wrongExamples.length && wrongExamples.every((w) => w.correctable) && wrongExamples.length <= maxCorrectable) {
    correctedExamples.push(...wrongExamples.map((w) => w.i));
  } else {
    failures.push(...wrongExamples.map((w) => w.msg));
  }

  // brute-force cross-check (examples + edge cases + stress inputs share indices with `all`)
  let stressAgree = 0;
  let bruteTimeouts = 0;
  const mismatches: string[] = [];
  bruteInputs.forEach((inp, i) => {
    if (!valid[i] || ref.runs[i].status !== "ok") return;
    const b = brute.runs[i];
    if (b.status === "timeout") {
      bruteTimeouts++;
      return;
    }
    if (b.status === "error") {
      mismatches.push(`bruteForcePython crashed on ${JSON.stringify(clip(inp, 200))}: ${tail(b.stderr, 4, 400)}`);
      return;
    }
    if (same(bruteOut[i], refOut[i])) stressAgree++;
    else {
      mismatches.push(
        `On input ${JSON.stringify(clip(inp, 200))} referencePython printed ${JSON.stringify(clip(refOut[i], 120))} but bruteForcePython printed ${JSON.stringify(clip(bruteOut[i], 120))}`,
      );
    }
  });
  if (mismatches.length) {
    failures.push(
      `Reference vs brute force disagree on ${mismatches.length} of ${bruteInputs.length} small inputs. Decide which one is wrong by working the input by hand, and fix it:\n  - ${mismatches.slice(0, 3).join("\n  - ")}`,
    );
  } else if (stressAgree < 6) {
    failures.push(`bruteForcePython could only verify ${stressAgree} small inputs (${bruteTimeouts} timed out); it must finish within a second for n ≤ 12.`);
  }

  // timing and growth of the reference on the scaling inputs
  const baseMs = Math.min(...exInputs.map((_, i) => ref.runs[idx.ex + i].timeMs));
  const samples = scalingOk.map((s, i) => ({ n: s.n, ms: ref.runs[idx.scaling + i].timeMs }));
  const refMax = samples.reduce((m, s) => (s.ms > m.ms ? s : m), samples[0]);
  const slope = growthSlope(samples, baseMs);
  // timeLimitMs is the runner's base limit (C++); Python gets a multiple of it. The Python reference must
  // fit in the BASE limit, which leaves an optimal-but-less-tuned Python solution ~3x headroom.
  let timeLimitMs = spec.timeLimitMs;
  if (refMax.ms > timeLimitMs) {
    const needed = Math.ceil((refMax.ms * 1.25) / 500) * 500;
    if (needed <= MAX_TIME_LIMIT_MS) timeLimitMs = needed;
    else {
      failures.push(
        `referencePython takes ${refMax.ms} ms on the largest input (n=${refMax.n}); it should take about 50–500 ms. Lower the maximum n in the constraints (and scalingSizes) or make the reference faster.`,
      );
    }
  }
  const claimed = spec.optimal.time;
  if (slope !== null && refMax.ms - baseMs >= 150 && slope > EXPONENT[claimed] + 0.75) {
    failures.push(
      `referencePython's runtime grows like n^${slope.toFixed(2)} (${samples.map((s) => `n=${s.n}: ${s.ms} ms`).join(", ")}) but optimal.time is ${claimed}. Make the reference optimal, or correct optimal.time if the claim is wrong.`,
    );
  }

  // naive solutions must not pass: first round only (after a repair a weak-but-correct problem is kept)
  const bruteRun = bruteLarge?.runs[0];
  const bruteWithinLimit = bruteRun ? bruteRun.status === "ok" && bruteRun.timeMs <= timeLimitMs : null;
  if (bruteWithinLimit && opts.difficulty >= 3 && !opts.afterRepair && !opts.implementation && largestTestable) {
    failures.push(
      `bruteForcePython solves the largest test (n=${largestTestable.n}) in ${bruteRun?.timeMs} ms — within the ${timeLimitMs} ms limit, so a naive solution would pass. Raise the maximum n in the constraints (and scalingSizes, largest at the new maximum) so the naive approach times out while the reference stays around 50–500 ms.`,
    );
  }

  if (failures.length) return { ok: false, failures };

  // 3 ─ assemble tests (expected outputs are the reference's).
  const tests: TestCase[] = [];
  const seen = new Set<string>();
  const add = (input: string, expected: string, hidden: boolean) => {
    if (seen.has(input)) return;
    seen.add(input);
    tests.push({ input, expected, hidden });
  };
  spec.examples.forEach((ex, i) => add(ex.input, refOut[idx.ex + i], false));
  const nEx = tests.length;
  edges.forEach((e, i) => {
    if (valid[idx.edge + i] && tests.length < nEx + 5) add(e, refOut[idx.edge + i], true);
  });
  const nEdge = tests.length - nEx;
  const randomBudget = Math.max(3, 13 - tests.length - large.length);
  const randomPicks: number[] = [];
  for (let i = mediumInputs.length - 1; i >= 0; i--) randomPicks.push(idx.medium + i);
  for (let i = stressInputs.length - 1; i >= 0; i -= 2) randomPicks.push(idx.stress + i);
  const before = tests.length;
  for (const i of randomPicks) {
    if (tests.length - before >= randomBudget) break;
    add(all[i], refOut[i], true);
  }
  const nRandom = tests.length - before;
  const beforeLarge = tests.length;
  for (const i of largeIdx) add(all[i], refOut[i], true);
  const nLarge = tests.length - beforeLarge;

  return {
    ok: true,
    data: {
      tests,
      exampleOutputs: spec.examples.map((_, i) => refOut[idx.ex + i]),
      correctedExamples,
      validEdges,
      scalingSizes: scalingOk.map((s) => s.n),
      timeLimitMs,
      stats: {
        stressAgree,
        bruteTimeouts,
        droppedEdges,
        refMaxMs: refMax.ms,
        refMaxN: refMax.n,
        slope,
        bruteWithinLimit,
        counts: { examples: nEx, edges: nEdge, random: nRandom, large: nLarge },
      },
    },
  };
}

// ───────────────────────────── repair ─────────────────────────────

function specForRepair(spec: Spec): string {
  const { topics: _t, tags: _g, ...rest } = spec;
  void _t;
  void _g;
  return JSON.stringify(rest, null, 1);
}

async function repairSpec(spec: Spec, failures: string[], topic: CodingTopic): Promise<Patch> {
  const notes = topicNotes(topic);
  return chatJSON({
    system: SETTER_SYSTEM,
    prompt: [
      `Your coding problem failed verification. Here it is:`,
      specForRepair(spec),
      ...(notes.length ? [``, `TOPIC RULES (still apply)`, ...notes] : []),
      ``,
      `VERIFICATION FAILURES`,
      ...failures.map((f) => `- ${f}`),
      ``,
      `Work out the true cause first (a wrong example output, a bug in the reference, a bug in the brute force, a generator or`,
      `validator that disagrees with the constraints, an ambiguous rule in the statement, constraints too large…). Then return`,
      `ONLY the fields you change, each one complete (full programs, full example list). Keep the title and the core idea.`,
      `Everything must stay mutually consistent: if you change a rule, constraint or format, update the statement, formats,`,
      `examples and every program that depends on it. Example outputs must be exactly what the (fixed) reference prints.`,
    ].join("\n"),
    schema: PatchSchema,
    name: "problem_patch",
    effort: "medium",
    maxTokens: 14_000,
    temperature: 0.2,
  });
}

function applyPatch(spec: Spec, patch: Patch): Spec {
  const next: Spec = { ...spec };
  if (patch.statement) next.statement = patch.statement;
  if (patch.inputFormat) next.inputFormat = patch.inputFormat;
  if (patch.outputFormat) next.outputFormat = patch.outputFormat;
  if (patch.constraints?.length) next.constraints = patch.constraints;
  if (patch.optimal) next.optimal = patch.optimal;
  if (patch.referencePython) next.referencePython = patch.referencePython;
  if (patch.bruteForcePython) next.bruteForcePython = patch.bruteForcePython;
  if (patch.examples?.length) next.examples = patch.examples;
  if (patch.edgeCaseInputs?.length) next.edgeCaseInputs = patch.edgeCaseInputs;
  if (patch.inputValidatorPython) next.inputValidatorPython = patch.inputValidatorPython;
  if (patch.randomInputGeneratorPython) next.randomInputGeneratorPython = patch.randomInputGeneratorPython;
  if (patch.scalingSizes?.length) next.scalingSizes = patch.scalingSizes;
  if (patch.timeLimitMs) next.timeLimitMs = patch.timeLimitMs;
  if (patch.hints?.length) next.hints = patch.hints;
  if (patch.followUps?.length) next.followUps = patch.followUps;
  return sanitize(next);
}

// ───────────────────────────── hints & follow-ups (when the draft left them out) ─────────────────────────────

const ExtrasSchema = z.object({
  hints: z.array(z.string()).describe("2–3 progressive hints: the first nudges, the last points at the key idea; none is the full solution"),
  followUps: z.array(z.string()).describe("3–5 interviewer follow-ups on complexity, scale, streaming, variations in the candidate's domain"),
});

async function draftExtras(spec: Spec): Promise<{ hints: string[]; followUps: string[] }> {
  const r = await chatJSON({
    system: "You are a senior interviewer preparing hints and follow-up questions for a coding assessment problem.",
    prompt: [
      `PROBLEM "${spec.title}"`,
      spec.statement,
      `CONSTRAINTS: ${spec.constraints.join("; ")}`,
      `INTENDED SOLUTION (${spec.optimal.time} time, ${spec.optimal.space} space): ${spec.optimal.approach}`,
      ``,
      `Write 2–3 progressive hints and 3–5 spoken follow-up questions.`,
    ].join("\n"),
    schema: ExtrasSchema,
    name: "hints_followups",
    effort: "low",
    maxTokens: 3000,
    temperature: 0.4,
  });
  return {
    hints: r.hints.map((h) => h.trim()).filter(Boolean).slice(0, 3),
    followUps: r.followUps.map((f) => f.trim()).filter(Boolean).slice(0, 5),
  };
}

// ───────────────────────────── blind review of the statement ─────────────────────────────

const ReviewSchema = z.object({
  examples: z.array(
    z.object({
      working: z.string().describe("brief step-by-step application of the statement's rules to this input"),
      output: z.string().describe("the exact output the statement requires for this input"),
      explanation: z.string().describe("1–3 sentences for the candidate explaining why this is the output"),
    }),
  ),
});

type Review = z.infer<typeof ReviewSchema>;

function sameTokens(a: string, b: string): boolean {
  const t = (s: string) => s.trim().split(/\s+/).join(" ");
  return t(a) === t(b);
}

/**
 * The blind reader works real-valued examples by hand, so it only has to land close (2% / 0.002): the
 * check is about the statement meaning what the code computes, not about hand arithmetic.
 */
function reviewAgrees(a: string, b: string, float: boolean): boolean {
  if (sameTokens(a, b)) return true;
  return float && floatOutputsMatch(a.trim().split(/\s+/).join(" "), b.trim().split(/\s+/).join(" "), 2e-3, 2e-2);
}

async function blindSolve(spec: Spec, inputs: string[], effort: "medium" | "high"): Promise<Review> {
  return chatJSON({
    system:
      "You are a meticulous reviewer of coding assessment problems. You apply a problem statement's rules exactly as written — never what you guess the author meant.",
    prompt: [
      `PROBLEM "${spec.title}"`,
      spec.statement,
      `INPUT FORMAT:\n${spec.inputFormat}`,
      `OUTPUT FORMAT:\n${spec.outputFormat}`,
      `CONSTRAINTS:\n${spec.constraints.map((c) => `- ${c}`).join("\n")}`,
      ``,
      `Solve each example input below BY HAND from the statement alone: work it through step by step, give the exact`,
      `output the statement requires, and a short explanation for the candidate (no "wait"/"actually" — final reasoning only).`,
      ...inputs.map((inp, i) => `\nEXAMPLE ${i + 1} input:\n${inp}`),
    ].join("\n"),
    schema: ReviewSchema,
    name: "blind_review",
    effort,
    maxTokens: 12_000,
    temperature: 0,
  });
}

/**
 * Independent reading of the statement: a separate LLM call sees only the statement, formats and the
 * example inputs and must derive each output. The reference and brute force come from the same drafting
 * call and can share its misreading; this catches statements that don't say what the code computes.
 * A disagreement is re-checked once at higher effort before it counts. Returns rewritten explanations.
 */
export async function reviewStatement(
  spec: Spec,
  verifiedOutputs: string[],
  opts: { float?: boolean } = {},
): Promise<{ ok: true; explanations: string[] } | { ok: false; failures: string[] }> {
  const float = Boolean(opts.float);
  const inputs = spec.examples.map((e) => e.input);
  const first = await blindSolve(spec, inputs, "medium");
  if (first.examples.length !== inputs.length) return { ok: false, failures: ["review returned the wrong number of examples"] };
  const explanations = first.examples.map((e) => e.explanation.trim());
  const bad = inputs.map((_, i) => i).filter((i) => !reviewAgrees(first.examples[i].output, verifiedOutputs[i], float));
  if (bad.length === 0) return { ok: true, explanations };
  const second = await blindSolve(spec, bad.map((i) => inputs[i]), "high");
  const failures: string[] = [];
  bad.forEach((i, k) => {
    const r = second.examples[k];
    if (r && reviewAgrees(r.output, verifiedOutputs[i], float)) {
      explanations[i] = r.explanation.trim();
    } else {
      failures.push(
        `An independent reader applying the statement literally to example ${i + 1} (input ${JSON.stringify(clip(inputs[i], 160))}) gets ${JSON.stringify(clip(r?.output ?? first.examples[i].output, 80))}, but the reference and brute force print ${JSON.stringify(clip(verifiedOutputs[i], 80))}. Their reasoning: ${clip(r?.working ?? first.examples[i].working, 400)} — the statement does not say what the code computes. Make the rules exact (fix the statement) or fix both programs, so that all agree.`,
      );
    }
  });
  return failures.length ? { ok: false, failures } : { ok: true, explanations };
}

// ───────────────────────────── starter code ─────────────────────────────

type Starters = Record<Language, string>;

async function draftStarters(spec: Spec, difficulty: Difficulty, topic: CodingTopic): Promise<Starters> {
  const s = await chatJSON({
    system: "You write clean, idiomatic starter code (I/O boilerplate) for coding assessments. You never include solution logic.",
    prompt: starterPrompt(spec, difficulty, topic),
    schema: StarterSchema,
    name: "starter_code",
    effort: "low",
    maxTokens: 8000,
    temperature: 0.2,
  });
  return {
    python: stripFences(s.python),
    javascript: stripFences(s.javascript),
    cpp: stripFences(s.cpp),
    java: stripFences(s.java),
  };
}

async function checkStarter(language: Language, code: string, inputs: string[]): Promise<string | null> {
  if (code.trim().length < 30) return "the program is empty";
  if (language === "java" && !/public\s+class\s+Main\b/.test(code)) return "the Java class must be `public class Main`";
  const r = await runBatch(language, code, inputs, 5000);
  if (r.compileError) return `compile error:\n${clip(r.compileError, 1200)}`;
  const bad = firstBad(r.runs);
  if (bad >= 0) return `on input ${JSON.stringify(clip(inputs[bad], 200))} it ${describeRun(r.runs[bad])}`;
  return null;
}

async function fixStarter(spec: Spec, language: Language, code: string, problem: string): Promise<string> {
  const r = await chatJSON({
    system: "You fix starter code (I/O boilerplate) for coding assessments. Keep `solve` a placeholder without solution logic.",
    prompt: [
      `This ${language} starter program for "${spec.title}" failed in the sandbox: ${problem}`,
      ``,
      `INPUT FORMAT:\n${spec.inputFormat}`,
      `OUTPUT FORMAT:\n${spec.outputFormat}`,
      ``,
      `PROGRAM:\n\`\`\`\n${code}\n\`\`\``,
      ``,
      `Return the complete corrected program. It must parse every valid input (read tokens, not lines), call solve(...)`,
      `and print its placeholder result without crashing.${language === "java" ? " The class must be `public class Main`." : ""}`,
    ].join("\n"),
    schema: FixSchema,
    name: "fixed_program",
    effort: "low",
    maxTokens: 6000,
    temperature: 0.1,
  });
  return stripFences(r.code);
}

async function verifyStarters(
  spec: Spec,
  starters: Starters,
  inputs: string[],
): Promise<{ ok: true; code: Starters; fixed: Language[] } | { ok: false; reason: string }> {
  const code = { ...starters };
  const fixed: Language[] = [];
  const results = await Promise.all(
    LANGS.map(async (lang) => {
      let problem = await checkStarter(lang, code[lang], inputs);
      if (!problem) return null;
      debug(`starter ${lang} failed: ${clip(problem, 300)}`);
      try {
        code[lang] = await fixStarter(spec, lang, code[lang], problem);
        fixed.push(lang);
        problem = await checkStarter(lang, code[lang], inputs);
      } catch (err) {
        problem = `fix failed: ${errorMessage(err)}`;
      }
      return problem ? `${lang}: ${clip(problem, 300)}` : null;
    }),
  );
  const failed = results.filter((r): r is string => r !== null);
  return failed.length ? { ok: false, reason: `starter code: ${failed.join(" | ")}` } : { ok: true, code, fixed };
}

// ───────────────────────────── orchestration ─────────────────────────────

export interface CodingReport {
  ok: boolean;
  title: string | null;
  topic: string;
  difficulty: Difficulty;
  anchor: string | null;
  reason: string | null;
  /** failures of each verification round */
  rounds: string[][];
  repairs: number;
  starterFixes: Language[];
  /** example outputs replaced by the verified ones (with rewritten explanations) */
  correctedExamples: number;
  timings: { totalMs: number; draftMs: number; verifyMs: number; reviewMs: number; repairMs: number; starterMs: number };
  stats: Verified["stats"] | null;
  timeLimitMs: number | null;
}

/**
 * Process-wide: at most 2 coding generations at a time (LLM- and sandbox-heavy). Their sandbox jobs are
 * further serialized to one runner slot (see sandbox.ts), so candidates' runs always find a free slot.
 */
export const MAX_CONCURRENT_CODING = 2;
const codingSlots = ((globalThis as unknown as { __pmGenCodingSem?: Semaphore }).__pmGenCodingSem ??= new Semaphore(
  MAX_CONCURRENT_CODING,
));

export function withCodingSlot<T>(fn: () => Promise<T>): Promise<T> {
  return codingSlots.use(fn);
}

export async function generateCodingDetailed(
  ctx: GenerationContext,
): Promise<{ problem: StoredCodingProblem | null; report: CodingReport }> {
  const t0 = Date.now();
  const target = pickTarget(ctx);
  const report: CodingReport = {
    ok: false,
    title: null,
    topic: target.topic.id,
    difficulty: ctx.difficulty,
    anchor: target.anchor?.name ?? null,
    reason: null,
    rounds: [],
    repairs: 0,
    starterFixes: [],
    correctedExamples: 0,
    timings: { totalMs: 0, draftMs: 0, verifyMs: 0, reviewMs: 0, repairMs: 0, starterMs: 0 },
    stats: null,
    timeLimitMs: null,
  };
  const fail = (reason: string) => {
    report.reason = reason;
    report.timings.totalMs = Date.now() - t0;
    log(`coding failed ${secs(report.timings.totalMs)} d${ctx.difficulty} ${target.topic.id}${report.title ? ` "${report.title}"` : ""}: ${clip(reason, 400)}`);
    return { problem: null, report };
  };

  try {
    // draft
    let t = Date.now();
    let spec = sanitize(
      await chatJSON({
        system: SETTER_SYSTEM,
        prompt: draftPrompt(ctx, target),
        schema: SpecSchema,
        name: "coding_problem",
        effort: "medium",
        maxTokens: 16_000,
        temperature: 0.8,
      }),
    );
    report.timings.draftMs = Date.now() - t;
    report.title = spec.title;
    debug(`drafted "${spec.title}" in ${secs(report.timings.draftMs)} (${target.topic.id}, anchor ${target.anchor?.name ?? "role"})`);
    if (isNearDuplicateTitle(spec.title, ctx.avoidTitles)) return fail(`title "${spec.title}" duplicates one the user has seen`);

    // starters in parallel with verification
    const starterStarted = Date.now();
    let starterFormat = `${spec.inputFormat}\n${spec.outputFormat}`;
    let starterPromise = draftStarters(spec, ctx.difficulty, target.topic).then(
      (s) => ({ ok: true as const, s }),
      (err: unknown) => ({ ok: false as const, err: errorMessage(err) }),
    );

    // hints / follow-ups the draft left out are written separately (never worth a repair round)
    const extrasPromise =
      spec.hints.length < 2 || spec.followUps.length < 3
        ? draftExtras(spec).catch(() => null)
        : Promise.resolve(null);

    // verify in the sandbox, then an independent blind reading of the statement (+ one repair round)
    const checker: OutputChecker | undefined = target.topic.float ? { ...FLOAT_CHECKER } : undefined;
    let data: Verified | null = null;
    let explanations: string[] = [];
    for (let round = 0; round < 2 && !data; round++) {
      t = Date.now();
      const v = await verifySpec(spec, {
        afterRepair: round > 0,
        difficulty: ctx.difficulty,
        checker,
        implementation: target.topic.implementation,
      });
      report.timings.verifyMs += Date.now() - t;
      let failures = v.ok ? [] : v.failures;
      if (v.ok) {
        t = Date.now();
        const review = await reviewStatement(spec, v.data.exampleOutputs, { float: Boolean(target.topic.float) });
        report.timings.reviewMs += Date.now() - t;
        if (review.ok) {
          data = v.data;
          explanations = review.explanations;
        } else failures = review.failures;
      }
      if (data) break;
      report.rounds.push(failures);
      debug(`round ${round + 1} failures:\n  ${failures.join("\n  ")}`);
      if (round === 1) return fail(`verification: ${failures.join(" / ")}`);
      t = Date.now();
      const patch = await repairSpec(spec, failures, target.topic);
      report.timings.repairMs = Date.now() - t;
      report.repairs = 1;
      debug(`repair: ${clip(patch.diagnosis, 400)}`);
      spec = applyPatch(spec, patch);
    }
    if (!data) return fail("verification did not converge");
    // verified outputs + the reviewer's explanations (derived from the statement alone)
    spec.examples = spec.examples.map((e, i) => ({ ...e, output: data.exampleOutputs[i], explanation: explanations[i] || e.explanation }));
    const extras = await extrasPromise;
    if (extras) {
      if (spec.hints.length < 2) spec.hints = extras.hints;
      if (spec.followUps.length < 3) spec.followUps = extras.followUps;
    }
    if (spec.hints.length < 1 || spec.followUps.length < 2) return fail("hints / follow-ups missing");
    report.stats = data.stats;
    report.timeLimitMs = data.timeLimitMs;
    report.correctedExamples = data.correctedExamples.length;

    // starters (regenerate if the repair changed the I/O format)
    const format = `${spec.inputFormat}\n${spec.outputFormat}`;
    if (format !== starterFormat) {
      starterFormat = format;
      starterPromise = draftStarters(spec, ctx.difficulty, target.topic).then(
        (s) => ({ ok: true as const, s }),
        (err: unknown) => ({ ok: false as const, err: errorMessage(err) }),
      );
    }
    const drafted = await starterPromise;
    if (!drafted.ok) return fail(`starter code generation: ${drafted.err}`);
    const starterInputs = [...spec.examples.map((e) => e.input), ...data.validEdges.slice(0, 4)];
    const st = await verifyStarters(spec, drafted.s, starterInputs);
    report.timings.starterMs = Date.now() - starterStarted;
    if (!st.ok) return fail(st.reason);
    report.starterFixes = st.fixed;

    // assemble
    const id = `gen:${nanoid(12)}`;
    const problem: StoredCodingProblem = {
      id,
      kind: "coding",
      generated: true,
      title: spec.title,
      difficulty: ctx.difficulty,
      topics: unique(spec.topics.map((x) => x.trim().toLowerCase()).filter(Boolean)).slice(0, 4),
      tags: unique([...target.topic.tags, ...canonicalTags(spec.tags).filter((t) => !LANGUAGE_TAGS.has(t))]).slice(0, 8),
      statement: spec.statement,
      inputFormat: spec.inputFormat,
      outputFormat: spec.outputFormat,
      constraints: spec.constraints,
      examples: spec.examples.map((e, i) => ({
        input: e.input.replace(/\n$/, ""),
        output: data.exampleOutputs[i],
        explanation: e.explanation || undefined,
      })),
      tests: data.tests,
      starterCode: st.code,
      optimal: spec.optimal,
      followUps: spec.followUps,
      hints: spec.hints,
      timeLimitMs: data.timeLimitMs,
      ...(checker ? { checker } : {}),
      scalingGenerator: { sizes: data.scalingSizes, python: scalingProgram(spec.randomInputGeneratorPython) },
      referencePython: spec.referencePython,
    };
    if (problem.topics.length === 0) problem.topics = target.topic.tags.slice(0, 2);

    report.ok = true;
    report.timings.totalMs = Date.now() - t0;
    const s = data.stats;
    log(
      `coding ok ${secs(report.timings.totalMs)} d${ctx.difficulty} ${target.topic.id} "${spec.title}" | draft ${secs(report.timings.draftMs)}, verify ${secs(report.timings.verifyMs)}, review ${secs(report.timings.reviewMs)}${report.repairs ? `, repair ${secs(report.timings.repairMs)}` : ""}${report.correctedExamples ? `, ${report.correctedExamples} example(s) corrected` : ""}, starters ${secs(report.timings.starterMs)}${st.fixed.length ? ` (fixed ${st.fixed.join(",")})` : ""} | tests ${data.tests.length} (${s.counts.examples} ex, ${s.counts.edges} edge, ${s.counts.random} rand, ${s.counts.large} large), brute agrees ${s.stressAgree}, ref ${s.refMaxMs}ms @ n=${s.refMaxN} (limit ${data.timeLimitMs}ms)${s.slope !== null ? `, slope ${s.slope.toFixed(2)} vs ${spec.optimal.time}` : ""}${s.bruteWithinLimit ? ", brute passes largest (weak constraints)" : ""}`,
    );
    return { problem, report };
  } catch (err) {
    return fail(`error: ${errorMessage(err)}`);
  }
}

// ───────────────────────────── scaling at evaluation time ─────────────────────────────

type Scaling = NonNullable<CodingProblem["scaling"]>;
const scalingCache = ((globalThis as unknown as { __pmGenScaling?: Map<string, Promise<Scaling | undefined>> }).__pmGenScaling ??=
  new Map());
const SCALING_CACHE_MAX = 8;
/** The runner's complexity benchmark also asks for n = 1 (startup baseline) and larger "extra" sizes. */
const EXTRA_FACTORS = [2, 4, 8];

/**
 * Generate every scaling input in one sandbox run: the listed sizes, n = 1 and the benchmark's extra
 * sizes. Generators clamp n to the problem's constraints, so an extra size is kept only while its input
 * really grows with n (otherwise the benchmark would time identical inputs under a larger n).
 */
async function buildScaling(problem: StoredCodingProblem): Promise<Scaling | undefined> {
  const sg = problem.scalingGenerator;
  if (!sg || !sg.python.trim()) return undefined;
  const sizes = unique(sg.sizes.filter((n) => Number.isFinite(n) && n >= 1).map((n) => Math.floor(n))).sort((a, b) => a - b);
  if (sizes.length < 2) return undefined;
  const largest = sizes[sizes.length - 1];
  const extras = EXTRA_FACTORS.map((f) => largest * f);
  const all = unique([1, ...sizes, ...extras]);
  const r = await runBatch("python", sg.python, all.map((n) => `${n}\n`), 6000, {
    maxOutputBytes: MAX_SCALING_INPUT_BYTES,
    priority: true,
  });
  if (r.compileError) return undefined;
  const out = new Map<number, string>();
  all.forEach((n, i) => {
    const run = r.runs[i];
    if (run?.status === "ok" && !run.truncated && run.stdout.trim()) out.set(n, run.stdout);
  });
  const usable = sizes.filter((n) => out.has(n));
  if (usable.length < 3) return undefined;
  const inputs = new Map<number, string>(usable.map((n) => [n, out.get(n)!]));
  if (out.has(1)) inputs.set(1, out.get(1)!);
  const baseBytes = out.get(largest)?.length ?? 0;
  if (baseBytes > 0) {
    for (const [i, n] of extras.entries()) {
      const input = out.get(n);
      if (!input || input.length < baseBytes * EXTRA_FACTORS[i] * 0.7) break;
      inputs.set(n, input);
    }
  }
  return {
    sizes: usable,
    generate: (n: number) => {
      const input = inputs.get(n);
      if (input === undefined) throw new Error(`no scaling input prepared for n=${n}`);
      return input;
    },
  };
}

export function prepareScalingCached(problem: StoredCodingProblem): Promise<Scaling | undefined> {
  const key = `${problem.id}:${problem.scalingGenerator?.sizes.join(",") ?? ""}`;
  const hit = scalingCache.get(key);
  if (hit) {
    scalingCache.delete(key);
    scalingCache.set(key, hit);
    return hit;
  }
  const p = buildScaling(problem).catch((err: unknown) => {
    log(`prepareScaling failed for ${problem.id}: ${errorMessage(err)}`);
    return undefined;
  });
  scalingCache.set(key, p);
  void p.then((s) => {
    if (!s) scalingCache.delete(key);
  });
  while (scalingCache.size > SCALING_CACHE_MAX) {
    const oldest = scalingCache.keys().next().value;
    if (oldest === undefined) break;
    scalingCache.delete(oldest);
  }
  return p;
}
