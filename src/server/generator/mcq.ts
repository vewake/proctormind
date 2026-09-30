import "server-only";
import { z } from "zod";
import { chatJSON } from "../llm";
import { TAGS } from "@/lib/tags";
import { practiceTopic, rolePreset } from "@/lib/roles";
import type { Difficulty, McqCategory, McqInstance } from "@/lib/types";
import { MCQ_CATEGORY_BASE_TAGS, MCQ_CATEGORY_BRIEF } from "./catalog";
import { candidateSummary, candidateTags, contextRole, pickAnchor } from "./context";
import { runBatch, sandboxAvailable } from "./sandbox";
import type { GenerationContext } from "./types";
import {
  canonicalTags,
  clip,
  debug,
  errorMessage,
  isNearDuplicateTitle,
  log,
  pickRandom,
  secs,
  shuffled,
  stripFences,
  tail,
  unique,
} from "./util";

/*
 * MCQ generation: one LLM call drafts the question (+ a Python answer program for quantitative/logical, and for
 * statistics/ML questions whose answer is computed from the prompt's numbers);
 * verification = structural checks, the Python program's output must match exactly the keyed option,
 * and an independent solver pass (options shuffled, no key shown) must pick the same option.
 * Options are shuffled again at the end so the key position is uniform.
 */

const NUMERIC_CATEGORIES: McqCategory[] = ["quantitative", "logical"];
/** answerPython is optional here: present when the answer is computed from numbers in the prompt */
const COMPUTED_CATEGORIES: McqCategory[] = ["statistics", "ml"];
/** In practice (a topic is set) only some questions use the candidate's own work as the scenario. */
const PRACTICE_ANCHOR_CHANCE = 0.2;
const LETTERS = ["A", "B", "C", "D"] as const;

const McqSchema = z.object({
  title: z.string().describe("3–7 words naming the concept, e.g. 'Phantom Reads Under Repeatable Read'"),
  prompt: z.string().describe("the question, self-contained; markdown allowed (a short code/SQL block is fine)"),
  options: z.array(z.string()).describe("exactly 4 options, each a short answer text without a leading letter"),
  answerIndex: z.number().describe("0-based index of the single correct option"),
  explanation: z.string().describe("2–4 sentences: why the key is right and why the most tempting distractor is wrong"),
  answerPython: z
    .string()
    .describe(
      "quantitative/logical: Python 3 program that computes the answer from scratch and prints it; statistics/ml: the same when the answer is computed from numbers in the prompt; otherwise empty",
    ),
  topics: z.array(z.string()).describe("1–3 lowercase topics, e.g. 'isolation levels'"),
  tags: z.array(z.string()).describe("2–6 tags from the allowed tag list"),
});
type McqDraft = z.infer<typeof McqSchema>;

const SolveSchema = z.object({
  working: z.string().describe("brief reasoning, at most 80 words"),
  answer: z.enum(LETTERS),
});

const DIFFICULTY_MCQ: Record<Difficulty, string> = {
  1: "easy: a direct application of one fact or formula",
  2: "easy-medium: one or two steps, one common trap among the distractors",
  3: "medium: requires understanding, not recall — a short scenario or two-step computation",
  4: "medium-hard: multi-step reasoning or a subtle distinction between close options",
  5: "hard: a tricky scenario where the obvious answer is wrong; demands precise understanding",
};

const MCQ_SYSTEM = `You write multiple-choice questions for campus and lateral hiring online assessments (HirePro, Mettl, AMCAT style).
Rules:
- Exactly 4 options and exactly ONE correct option. Distractors are plausible: each reflects a common mistake or misconception.
- Never use "All of the above", "None of the above", "Both A and B" or similar. Options are parallel in form and similar in length.
- Self-contained and unambiguous: all data needed is in the prompt; rely on standard, version-independent facts
  (state the database/language/OS when behavior depends on it). No trick wording, no negatively phrased stems unless bolded (**NOT**).
- Do not reveal the answer in the prompt or the title. Never refer to options by letter or position in the explanation.
- CS questions should feel practical: a short realistic scenario connected to the candidate's own stack when natural
  (a PostgreSQL user gets an isolation-level scenario, a React developer a rendering question). Code/SQL snippets go in
  fenced blocks and stay under 12 lines.
- Quantitative: realistic numbers that give an exact answer (integer, simple fraction or at most 2 decimals); units in every option.
- answerPython (quantitative and logical; statistics and ml when the answer is a computation on numbers in the prompt): a
  Python 3 program (standard library only) that computes the answer FROM THE PROBLEM DATA — brute force/enumeration where
  possible (e.g. try every seating permutation) — and prints only the correct option's text (or just its number). For
  everything else answerPython is "".`;

/**
 * MCQ category for a context without an explicit one: the practice topic's categories, else the role's
 * weighted categories (src/lib/roles.ts), else DSA.
 */
export function mcqCategoryFor(ctx: Pick<GenerationContext, "topic" | "roleId" | "targetRole">): McqCategory {
  const topic = ctx.topic ? practiceTopic(ctx.topic) : null;
  if (topic?.mcqCategories?.length) return pickRandom(topic.mcqCategories);
  const weights = Object.entries(rolePreset(contextRole(ctx)).mcqCategories) as [McqCategory, number][];
  const total = weights.reduce((a, [, w]) => a + w, 0);
  let r = Math.random() * total;
  for (const [c, w] of weights) {
    r -= w;
    if (r <= 0) return c;
  }
  return weights[0]?.[0] ?? "dsa";
}

function mcqPrompt(ctx: GenerationContext & { category: McqCategory }): string {
  const aptitude = NUMERIC_CATEGORIES.includes(ctx.category) || ctx.category === "verbal";
  const useResume = !ctx.topic || Boolean(ctx.anchor?.trim()) || Math.random() < PRACTICE_ANCHOR_CHANCE;
  const anchor = aptitude || !useResume ? null : pickAnchor(ctx, "mcq");
  const topic = ctx.topic ? practiceTopic(ctx.topic) : null;
  const avoid = ctx.avoidTitles.slice(0, 30);
  return [
    `Write ONE multiple-choice question.`,
    ``,
    `Category: ${ctx.category} — ${MCQ_CATEGORY_BRIEF[ctx.category]}`,
    ...(topic
      ? [`Practice topic: ${topic.label}${topic.concepts?.length ? ` — ask about one of: ${topic.concepts.join("; ")}` : ""}`]
      : []),
    `Difficulty ${ctx.difficulty}/5 — ${DIFFICULTY_MCQ[ctx.difficulty]}`,
    ``,
    `CANDIDATE`,
    candidateSummary(ctx),
    ...(anchor ? [`One piece of their work you may use as the scenario: ${anchor.text}`] : []),
    ...(NUMERIC_CATEGORIES.includes(ctx.category) || ctx.category === "verbal"
      ? [`(Aptitude question: the scenario may be light workplace flavor, but keep it a standard aptitude item.)`]
      : [`Connect the question to their stack where it fits naturally; otherwise ask a core concept of the category.`]),
    ...(avoid.length ? [``, `Do not repeat these (already seen): ${avoid.join(" | ")}`] : []),
    ``,
    `ALLOWED TAGS: ${TAGS.join(", ")}`,
  ].join("\n");
}

// ───────────────────────────── checks ─────────────────────────────

const BANNED = /\b(all|none|both|neither) of (the )?(above|these|them)\b|\bboth [a-d] and [a-d]\b|\ball the above\b/i;

function normText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[`*_"'’]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.。]$/, "")
    .trim();
}

/** The single number in a string (supports 1,200 / 3/4 / 25% / ₹ / $), or null if none or several. */
function soleNumber(s: string): { value: number; decimals: number } | null {
  const cleaned = s.replace(/(\d),(?=\d{3}\b)/g, "$1");
  const frac = cleaned.match(/^\D*?(-?\d+)\s*\/\s*(\d+)\D*$/);
  if (frac && Number(frac[2]) !== 0) return { value: Number(frac[1]) / Number(frac[2]), decimals: 6 };
  const nums = cleaned.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length !== 1) return null;
  const decimals = nums[0].includes(".") ? nums[0].split(".")[1].length : 0;
  return { value: Number(nums[0]), decimals };
}

function outputMatchesOption(out: string, option: string): boolean {
  const a = normText(out);
  const b = normText(option);
  if (!a) return false;
  if (a === b || a.replace(/[^a-z0-9]/g, "") === b.replace(/[^a-z0-9]/g, "")) return true;
  const x = soleNumber(out);
  const y = soleNumber(option);
  if (x && y) {
    const tol = Math.max(1e-6 * Math.max(1, Math.abs(y.value)), y.decimals > 0 && y.decimals < 6 ? 0.5 * 10 ** -y.decimals : 0);
    return Math.abs(x.value - y.value) <= tol + 1e-9;
  }
  return false;
}

function structuralProblem(d: McqDraft, category: McqCategory): string | null {
  if (d.options.length !== 4) return `expected 4 options, got ${d.options.length}`;
  if (!Number.isInteger(d.answerIndex) || d.answerIndex < 0 || d.answerIndex > 3) return `bad answerIndex ${d.answerIndex}`;
  if (d.prompt.trim().length < 20) return "prompt too short";
  if (d.explanation.trim().length < 20) return "explanation too short";
  if (d.options.some((o) => !o.trim())) return "empty option";
  if (new Set(d.options.map((o) => normText(o))).size !== 4) return "duplicate options";
  if (d.options.some((o) => BANNED.test(o))) return "uses an all/none-of-the-above style option";
  if (NUMERIC_CATEGORIES.includes(category)) {
    const nums = d.options.map((o) => soleNumber(o)?.value);
    if (nums.every((n) => n !== undefined) && new Set(nums).size !== 4) return "two options have the same value";
  }
  if (/^\s*\(?[A-Da-d][).:]\s/.test(d.options[0])) return "options carry letter prefixes";
  return null;
}

async function solveIndependently(d: McqDraft, category: McqCategory): Promise<number> {
  const order = shuffled([0, 1, 2, 3]);
  const r = await chatJSON({
    system: "You are a careful expert taking an assessment. Solve the question yourself and choose the single best option.",
    prompt: [
      `Category: ${category}`,
      ``,
      d.prompt,
      ``,
      ...order.map((orig, i) => `${LETTERS[i]}. ${d.options[orig]}`),
    ].join("\n"),
    schema: SolveSchema,
    name: "mcq_answer",
    effort: "low",
    maxTokens: 3000,
    temperature: 0,
  });
  return order[LETTERS.indexOf(r.answer)];
}

async function pythonCheck(d: McqDraft): Promise<string | null> {
  if (d.answerPython.trim().length < 5) return "answerPython is missing";
  const r = await runBatch("python", stripFences(d.answerPython), [""], 5000);
  const run = r.runs[0];
  if (!run || run.status !== "ok") return `answerPython ${run?.status ?? "failed"}: ${tail(run?.stderr ?? "", 3, 200)}`;
  const out = run.stdout.trim().split("\n").pop() ?? "";
  const matches = d.options.map((o, i) => (outputMatchesOption(out, o) ? i : -1)).filter((i) => i >= 0);
  if (matches.length !== 1) return `answerPython printed ${JSON.stringify(clip(out, 80))}, matching ${matches.length} options`;
  if (matches[0] !== d.answerIndex) return `answerPython printed ${JSON.stringify(clip(out, 80))} = option ${matches[0]}, key is ${d.answerIndex}`;
  return null;
}

export interface McqResult {
  title: string;
  topics: string[];
  tags: string[];
  instance: McqInstance;
}

export interface McqReport {
  ok: boolean;
  category: McqCategory;
  title: string | null;
  reason: string | null;
  checks: string[];
  ms: number;
}

export async function generateMcqDetailed(
  ctx: GenerationContext & { category: McqCategory },
): Promise<{ mcq: McqResult | null; report: McqReport }> {
  const t0 = Date.now();
  const report: McqReport = { ok: false, category: ctx.category, title: null, reason: null, checks: [], ms: 0 };
  const fail = (reason: string) => {
    report.reason = reason;
    report.ms = Date.now() - t0;
    log(`mcq failed ${secs(report.ms)} ${ctx.category}${report.title ? ` "${report.title}"` : ""}: ${clip(reason, 300)}`);
    return { mcq: null, report };
  };
  try {
    const d = await chatJSON({
      system: MCQ_SYSTEM,
      prompt: mcqPrompt(ctx),
      schema: McqSchema,
      name: "mcq",
      effort: "medium",
      maxTokens: 6000,
      temperature: 0.8,
    });
    d.answerIndex = Math.round(d.answerIndex);
    d.options = d.options.map((o) => o.trim().replace(/^\(?[A-D][).:]\s+/, ""));
    report.title = d.title.trim();
    const bad = structuralProblem(d, ctx.category);
    if (bad) return fail(bad);
    if (isNearDuplicateTitle(d.title, ctx.avoidTitles)) return fail(`title "${d.title}" duplicates a seen one`);

    const numeric = NUMERIC_CATEGORIES.includes(ctx.category);
    const computed = numeric || (COMPUTED_CATEGORIES.includes(ctx.category) && stripFences(d.answerPython).trim().length >= 20);
    const canRun = computed && (await sandboxAvailable());
    // numeric categories without a sandbox need two independent agreeing solves
    const solves = numeric && !canRun ? 2 : 1;
    const [py, ...picks] = await Promise.all([
      canRun ? pythonCheck(d) : Promise.resolve(null),
      ...Array.from({ length: solves }, () => solveIndependently(d, ctx.category)),
    ]);
    if (py) return fail(py);
    if (canRun) report.checks.push("python");
    for (const p of picks) {
      if (p !== d.answerIndex) return fail(`independent solver chose option ${p}, key is ${d.answerIndex}`);
    }
    report.checks.push(`solver x${solves}`);

    // shuffle so the key position is uniform
    const order = shuffled([0, 1, 2, 3]);
    const options = order.map((i) => d.options[i].trim());
    const answerIndex = order.indexOf(d.answerIndex);
    const tags = unique([...canonicalTags(d.tags), ...MCQ_CATEGORY_BASE_TAGS[ctx.category]]);
    const relevant = candidateTags(ctx).filter((t) => tags.includes(t));
    debug(`mcq "${d.title}" relevant tags: ${relevant.join(",")}`);
    report.ok = true;
    report.ms = Date.now() - t0;
    log(`mcq ok ${secs(report.ms)} ${ctx.category} d${ctx.difficulty} "${d.title.trim()}" (${report.checks.join(", ")})`);
    return {
      mcq: {
        title: d.title.trim(),
        topics: unique(d.topics.map((t) => t.trim().toLowerCase()).filter(Boolean)).slice(0, 3),
        tags: tags.slice(0, 8),
        instance: { prompt: d.prompt.trim(), options, answerIndex, explanation: d.explanation.trim() },
      },
      report,
    };
  } catch (err) {
    return fail(`error: ${errorMessage(err)}`);
  }
}
