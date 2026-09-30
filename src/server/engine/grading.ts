import "server-only";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { HttpError } from "@/server/http";
import { chatJSON, llmEnabled } from "@/server/llm";
import { evaluateCoding, getRunnerMode } from "@/server/runner";
import { resolveCodingProblem } from "@/server/problems";
import { prepareScaling } from "@/server/generator";
import { isUntouchedStarter } from "@/server/agent/code-facts";
import type {
  CodingEvaluation,
  ConceptualEvaluation,
  ItemEvaluation,
  ItemInstance,
  Language,
  McqEvaluation,
  RunResult,
} from "@/lib/types";
import { clamp, errorMessage, round, timeboxed } from "./util";

export interface GradeResult {
  evaluation: ItemEvaluation;
  /** 0..1 item score used by IRT */
  score: number;
  /** coding submissions are also logged to code_runs */
  codeRun?: { language: Language; code: string; result: RunResult };
}

export const RUNNER_UNAVAILABLE =
  "The code runner is unavailable right now. Start Docker (or set RUNNER_MODE=local for unsandboxed local runs) and try again.";

// ───────────── MCQ ─────────────

export function gradeMcq(
  instance: Extract<ItemInstance, { kind: "mcq" }>,
  choiceIndex: number,
  startedAt: string,
): GradeResult {
  const correct = choiceIndex === instance.answerIndex;
  const evaluation: McqEvaluation = {
    kind: "mcq",
    correct,
    choiceIndex,
    answerIndex: instance.answerIndex,
    explanation: instance.explanation,
    timeSec: Math.max(0, Math.round((Date.now() - Date.parse(startedAt)) / 1000)),
  };
  return { evaluation, score: correct ? 1 : 0 };
}

// ───────────── coding ─────────────

export function codingScore(e: Pick<CodingEvaluation, "correctness" | "efficiency">): number {
  if (e.correctness <= 0) return 0;
  return clamp(0.7 * e.correctness + 0.3 * e.efficiency, 0, 1);
}

export async function gradeCoding(
  instance: Extract<ItemInstance, { kind: "coding" }>,
  language: Language,
  code: string,
): Promise<GradeResult> {
  const base = resolveCodingProblem(instance);
  if (!base) throw new HttpError(500, "This coding problem is no longer available");
  if ((await getRunnerMode()) === "unavailable") throw new HttpError(503, RUNNER_UNAVAILABLE);
  let problem = base;
  if (instance.problem) {
    try {
      problem = { ...base, scaling: await prepareScaling(instance.problem) };
    } catch (err) {
      console.warn(`[engine] prepareScaling failed for ${instance.bankId}: ${errorMessage(err)}`);
    }
  }
  let evaluation: CodingEvaluation;
  try {
    evaluation = await evaluateCoding(problem, language, code);
  } catch (err) {
    console.error(`[engine] evaluateCoding failed for ${instance.bankId}:`, err);
    throw new HttpError(502, "The code runner failed while evaluating your submission. Please try again.");
  }
  evaluation = { ...evaluation, static: honestQuality(evaluation, code, problem.starterCode?.[language]) };
  return {
    evaluation,
    score: round(codingScore(evaluation), 4),
    codeRun: { language, code, result: evaluation.run },
  };
}

/**
 * Static analysis can't tell a clean starter template from a real solution. Don't let the report praise
 * code quality for an untouched starter (score 0) or for code that passes nothing (capped at 20).
 */
function honestQuality(e: CodingEvaluation, code: string, starter: string | undefined): CodingEvaluation["static"] {
  if (isUntouchedStarter(code, starter)) {
    return {
      ...e.static,
      score: 0,
      issues: [...e.static.issues, "Submitted code is essentially the unmodified starter template."],
    };
  }
  if (e.correctness <= 0) {
    return {
      ...e.static,
      score: Math.min(e.static.score, 20),
      issues: [...e.static.issues, "No tests passed, so code quality is not credited yet."],
    };
  }
  return e.static;
}

// ───────────── conceptual ─────────────

const GRADE_TIMEOUT_MS = 12_000;

/** The candidate's answer: spoken transcript turns for the item + any typed text. */
export function conceptualAnswer(interviewId: string, itemId: string, typed: string): string {
  const spoken = db
    .select({ text: schema.transcriptTurns.text })
    .from(schema.transcriptTurns)
    .where(
      and(
        eq(schema.transcriptTurns.interviewId, interviewId),
        eq(schema.transcriptTurns.itemId, itemId),
        eq(schema.transcriptTurns.role, "candidate"),
      ),
    )
    .orderBy(asc(schema.transcriptTurns.createdAt))
    .all()
    .map((t) => t.text.trim())
    .filter(Boolean)
    .join("\n");
  return [spoken, typed.trim()].filter(Boolean).join("\n\n");
}

function wordCount(s: string): number {
  return s.split(/\s+/).filter(Boolean).length;
}

const LlmGrade = z.object({
  covered: z.array(z.number()).describe("numbers (1-based) of the rubric points the answer genuinely covers"),
  score: z.number().describe("overall quality 0.0-1.0"),
  feedback: z.string().describe("1-2 sentences to the candidate: what was strong and the most important gap"),
});

export async function gradeConceptual(opts: {
  interviewId: string;
  itemId: string;
  instance: Extract<ItemInstance, { kind: "conceptual" }>;
  typed: string;
}): Promise<GradeResult> {
  const { instance } = opts;
  const rubric = instance.rubric.filter((r) => r.trim());
  const answer = conceptualAnswer(opts.interviewId, opts.itemId, opts.typed);
  if (wordCount(answer) < 3) {
    const evaluation: ConceptualEvaluation = {
      kind: "conceptual",
      score: 0,
      coveredPoints: [],
      missedPoints: rubric,
      feedback:
        "No answer was captured for this question. Talk through your reasoning out loud (or type it) — even a partial answer earns credit.",
    };
    return { evaluation, score: 0 };
  }
  if (llmEnabled() && rubric.length > 0) {
    try {
      return await gradeWithLlm(instance.prompt, rubric, answer);
    } catch (err) {
      console.warn(`[engine] LLM grading failed, using keyword fallback: ${errorMessage(err)}`);
    }
  }
  // behavioral (STAR) answers never echo the rubric's words — grade their structure instead
  if (instance.bankId.startsWith("beh:") || isStarRubric(rubric)) return gradeStar(rubric, answer);
  return gradeByKeywords(rubric, answer);
}

async function gradeWithLlm(question: string, rubric: string[], answer: string): Promise<GradeResult> {
  const clipped = answer.length > 6000 ? answer.slice(-6000) : answer;
  const out = await timeboxed(GRADE_TIMEOUT_MS, (signal) =>
    chatJSON({
      system:
        "You are a fair, rigorous technical interviewer grading a spoken answer against a rubric. Reply with JSON only.",
      prompt: `QUESTION:
${question}

RUBRIC — key points a strong answer covers:
${rubric.map((r, i) => `${i + 1}. ${r}`).join("\n")}

CANDIDATE'S ANSWER (speech-to-text transcript; ignore transcription glitches and filler words):
<<<
${clipped}
>>>

Grade it:
- covered: the numbers of the rubric points the answer genuinely conveys (paraphrases count; name-dropping a term without explaining it does not).
- score: 0.0-1.0 overall — mostly the share of points covered, adjusted for technical accuracy and depth (wrong statements lower it).
- feedback: 1-2 sentences addressed to the candidate ("you"): what was strong, and the single most important thing missing or wrong. No preamble.`,
      schema: LlmGrade,
      name: "grade",
      effort: "low",
      maxTokens: 800,
      temperature: 0.1,
      signal,
    }),
  );
  const coveredIdx = new Set(
    out.covered.map((n) => Math.round(n) - 1).filter((i) => Number.isInteger(i) && i >= 0 && i < rubric.length),
  );
  const coveredPoints = rubric.filter((_, i) => coveredIdx.has(i));
  const missedPoints = rubric.filter((_, i) => !coveredIdx.has(i));
  const coverage = coveredPoints.length / rubric.length;
  const llmScore = clamp(Number.isFinite(out.score) ? (out.score > 1 ? out.score / 100 : out.score) : coverage, 0, 1);
  const score = round(clamp(0.6 * llmScore + 0.4 * coverage, 0, 1), 4);
  const feedback = out.feedback.replace(/\s+/g, " ").trim() || keywordFeedback(coveredPoints.length, rubric.length, missedPoints);
  return { evaluation: { kind: "conceptual", score, coveredPoints, missedPoints, feedback }, score };
}

// ───────────── keyword fallback ─────────────

const STOP = new Set(
  "a an the and or but if then than that this these those with without for from into onto of on in at to by as is are was were be been being it its it's their them they you your we our can could should would will may might must do does did how what why when where which who whom whose not no yes also such very more most less least use used using uses via per each other any all some one two about over under between both either neither".split(
    " ",
  ),
);

function stem(w: string): string {
  return w.replace(/(ations?|ments?|ings?|ies|ed|es|s|ly)$/, "") || w;
}

function keywords(s: string): string[] {
  return [
    ...new Set(
      s
        .toLowerCase()
        .split(/[^a-z0-9+#]+/)
        .filter((w) => w.length >= 3 && !STOP.has(w))
        .map(stem)
        .filter((w) => w.length >= 3),
    ),
  ];
}

function keywordFeedback(covered: number, total: number, missed: string[]): string {
  if (total === 0) return "Thanks — your answer was recorded.";
  if (covered === total) return "You covered all the key points — a well-rounded answer.";
  const head = covered === 0 ? "Your answer didn't reach the key points yet." : `You covered ${covered} of ${total} key points.`;
  return `${head} To strengthen it, discuss: ${missed[0].replace(/\.$/, "")}.`;
}

export function gradeByKeywords(rubric: string[], answer: string): GradeResult {
  const answerSet = new Set(keywords(answer));
  const coveredPoints: string[] = [];
  const missedPoints: string[] = [];
  for (const point of rubric) {
    const kws = keywords(point);
    const hits = kws.filter((k) => answerSet.has(k)).length;
    if (kws.length > 0 && (hits / kws.length >= 0.5 || hits >= 3)) coveredPoints.push(point);
    else missedPoints.push(point);
  }
  const coverage = rubric.length ? coveredPoints.length / rubric.length : 0;
  const lengthFactor = Math.min(1, wordCount(answer) / 60);
  const score = round(clamp(coverage * (0.75 + 0.25 * lengthFactor), 0, 1), 4);
  return {
    evaluation: {
      kind: "conceptual",
      score,
      coveredPoints,
      missedPoints,
      feedback: keywordFeedback(coveredPoints.length, rubric.length, missedPoints),
    },
    score,
  };
}

// ───────────── STAR fallback (behavioral) ─────────────

type StarPart = "situation" | "task" | "action" | "result" | "reflection";

/** Which STAR part a rubric point asks for (prep/behavioral's starRubric wording, or similar), if any. */
function starPartOf(point: string): StarPart | null {
  const p = point.toLowerCase();
  if (/\b(?:learn|reflect|differently|takeaway|lesson)/.test(p)) return "reflection";
  if (/\b(?:result|outcome|impact|measurable)/.test(p)) return "result";
  if (/\b(?:actions?|personally|they took|steps)\b/.test(p)) return "action";
  if (/\b(?:responsibilit|challenge|task|goal|role)/.test(p)) return "task";
  if (/\b(?:situation|context|background)\b/.test(p)) return "situation";
  return null;
}

/** A rubric that is (mostly) the STAR structure: situation, actions and result are all asked for. */
export function isStarRubric(rubric: string[]): boolean {
  const parts = new Set(rubric.map(starPartOf));
  return parts.has("situation") && parts.has("action") && parts.has("result");
}

const STAR_CUES: Record<StarPart, RegExp[]> = {
  situation: [
    /\b(?:when i was|while i was|at my (?:last|previous|current|first) (?:job|company|role|internship|team)|at (?:my )?(?:work|university|college|school)|last (?:year|summer|quarter|month|semester)|(?:a|one) (?:time|project)|(?:a few|two|three|several) (?:weeks|months|years) ago|in (?:19|20)\d\d|during (?:my|a|the|our)|our (?:team|company|product|service|app|project|startup|customers?)|the (?:project|team|situation|context) (?:was|had|needed))\b/,
    /\b(?:we were|we had|there was|it was|i was working|i worked)\b/,
  ],
  task: [
    /\b(?:i was (?:responsible|asked|tasked|in charge|leading|the (?:lead|owner|only))|my (?:job|role|task|goal|responsibility) was|i (?:needed|had) to|i owned|the (?:goal|challenge|problem|issue|risk) was|(?:we|i) (?:needed|had) to|deadline|at stake)\b/,
  ],
  action: [
    /\bi (?:(?:then|first|also|quickly|personally|immediately|eventually|finally) )?(?:\w+ed|built|wrote|led|made|set|took|ran|spoke|met|sat|chose|drove|found|began|brought|broke|dug|fought|gave|got|held|kept|put|rewrote|shipped|sought|split|taught|told|went|won|paired)\b/g,
  ],
  result: [
    /\b\d+(?:\.\d+)?\s*(?:%|percent|x\b|times\b|ms\b|milliseconds|seconds|minutes|hours|days|weeks|users|customers|people|tickets|bugs|k\b|m\b)/,
    /\b(?:from \S+ (?:\S+ )?to \S+|reduced|increased|improved|cut|saved|shipped|launched|delivered|resolved|grew|dropped|fell|halved|doubled|on time|ahead of schedule|as a result|in the end|the outcome|the result|which meant|it worked|went live|promoted|adopted)\b/,
  ],
  reflection: [
    /\b(?:i learned|i learnt|learned that|lesson|next time|would do (?:it )?differently|do differently|in hindsight|looking back|taught me|i realized|i realised|if i (?:did|had) it again|going forward|since then|now i (?:always|make sure|try)|what i(?:'d| would) change)\b/,
  ],
};

/** Offline behavioral grade: which STAR parts the answer has (situation, task, own actions, result, reflection). */
export function gradeStar(rubric: string[], answer: string): GradeResult {
  const text = answer.toLowerCase().replace(/[’‘]/g, "'");
  const has: Record<StarPart, boolean> = {
    situation: STAR_CUES.situation.some((re) => re.test(text)),
    task: STAR_CUES.task.some((re) => re.test(text)),
    // at least two first-person actions ("I profiled…, I added…") — "we did stuff" isn't their own action
    action: (text.match(STAR_CUES.action[0]) ?? []).length >= 2,
    result: STAR_CUES.result.some((re) => re.test(text)),
    reflection: STAR_CUES.reflection.some((re) => re.test(text)),
  };
  const words = wordCount(answer);
  const coveredPoints: string[] = [];
  const missedPoints: string[] = [];
  const answerSet = new Set(keywords(answer));
  for (const point of rubric) {
    const part = starPartOf(point);
    let ok: boolean;
    if (part) ok = has[part];
    else {
      const kws = keywords(point);
      const hits = kws.filter((k) => answerSet.has(k)).length;
      ok = kws.length > 0 && (hits / kws.length >= 0.5 || hits >= 3);
    }
    (ok ? coveredPoints : missedPoints).push(point);
  }
  const coverage = rubric.length ? coveredPoints.length / rubric.length : 0;
  // a STAR story takes room to tell: short answers can't carry all five parts convincingly
  const lengthFactor = Math.min(1, words / 90);
  const score = round(clamp(coverage * (0.7 + 0.3 * lengthFactor), 0, 1), 4);
  const feedback =
    missedPoints.length === 0
      ? "A complete STAR story — situation, your own actions, a concrete result and what you learned."
      : coveredPoints.length === 0
        ? "Tell one specific story: the situation, what you personally did, the result (ideally with numbers) and what you learned."
        : `You covered ${coveredPoints.length} of ${rubric.length} parts of a strong STAR answer. To strengthen it: ${missedPoints[0].replace(/\.$/, "").toLowerCase()}.`;
  return { evaluation: { kind: "conceptual", score, coveredPoints, missedPoints, feedback }, score };
}
