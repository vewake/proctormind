import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { newId } from "@/server/auth";
import { conflict, notFound } from "@/server/http";
import { chatJSON, llmEnabled } from "@/server/llm";
import { getProfile } from "@/server/queries";
import { resolveCodingProblem } from "@/server/problems";
import { matchRolePreset, practiceTopic } from "@/lib/roles";
import { practiceDifficultyFor, practiceHref, type Explanation, type ReviewItemView } from "@/lib/prep";
import { LANGUAGE_LABELS, type Difficulty, type Language, type RoleId } from "@/lib/types";
import type { Interview, InterviewItem } from "@/server/db/schema";
import { topicsForItem } from "./mastery";
import { aiBudget, clamp, clip, spendAi } from "./util";

/**
 * "Learn from this mistake": for a closed question (submitted or skipped), a short explainer of the key idea,
 * what went wrong in the candidate's own attempt, a walkthrough, pitfalls, a reference solution / model answer
 * and a one-click "try a similar one". Generated once per item and cached (item_explanations). Answers are only
 * ever shown for items that are no longer active.
 */

function loadOwnedItem(userId: string, itemId: string): { item: InterviewItem; interview: Interview } {
  const row = db
    .select({ item: schema.interviewItems, interview: schema.interviews })
    .from(schema.interviewItems)
    .innerJoin(schema.interviews, eq(schema.interviews.id, schema.interviewItems.interviewId))
    .where(and(eq(schema.interviewItems.id, itemId), eq(schema.interviews.userId, userId)))
    .get();
  if (!row) throw notFound("Question not found");
  return row;
}

function voicedAnswer(interviewId: string, itemId: string): string {
  const turns = db
    .select({ role: schema.transcriptTurns.role, text: schema.transcriptTurns.text })
    .from(schema.transcriptTurns)
    .where(and(eq(schema.transcriptTurns.interviewId, interviewId), eq(schema.transcriptTurns.itemId, itemId)))
    .orderBy(asc(schema.transcriptTurns.createdAt))
    .all();
  return clip(
    turns
      .filter((t) => t.role === "candidate")
      .map((t) => t.text)
      .join(" "),
    3000,
  );
}

function resultLine(item: InterviewItem): string | null {
  const ev = item.evaluation;
  if (item.status === "skipped") return "Skipped";
  if (!ev) return null;
  if (ev.kind === "coding") {
    if (ev.run.status === "compile_error") return "Didn't compile";
    return `${ev.run.passed} of ${ev.run.total} tests passed`;
  }
  if (ev.kind === "mcq") return ev.correct ? "Correct" : "Not quite";
  const total = ev.coveredPoints.length + ev.missedPoints.length;
  return total ? `Covered ${ev.coveredPoints.length} of ${total} key points` : null;
}

function itemTopics(item: InterviewItem): string[] {
  return topicsForItem({
    kind: item.kind,
    topics: item.content.topics ?? [],
    category: item.content.kind === "mcq" ? item.content.category : null,
  });
}

function roleOf(interview: Interview): RoleId {
  return interview.roleId ?? matchRolePreset(interview.targetRole);
}

function similarFor(item: InterviewItem, interview: Interview): Explanation["similar"] {
  const topics = itemTopics(item);
  const label =
    item.kind === "coding" ? "Try a similar problem" : item.kind === "mcq" ? "Try similar questions" : "Practise this topic out loud";
  return {
    href: practiceHref({
      topics: topics.slice(0, 1),
      difficulty: practiceDifficultyFor(item.difficulty),
      kinds: [item.kind],
      role: roleOf(interview),
    }),
    label,
  };
}

/** The question + the candidate's attempt (+ the cached explanation, if any). */
export function getReviewItem(userId: string, itemId: string): ReviewItemView {
  const { item, interview } = loadOwnedItem(userId, itemId);
  const closed = item.status !== "active";
  const c = item.content;
  const resp = item.response ?? item.draft;
  let attempt: ReviewItemView["attempt"] = null;
  if (resp?.kind === "coding" && resp.code.trim()) attempt = { language: resp.language, text: resp.code };
  else if (resp?.kind === "conceptual" && resp.text.trim()) attempt = { language: null, text: resp.text };
  else if (item.kind === "conceptual") {
    const said = voicedAnswer(interview.id, item.id);
    if (said) attempt = { language: null, text: said };
  }
  const inst = item.instance;
  const cached = closed
    ? (db.select().from(schema.itemExplanations).where(eq(schema.itemExplanations.itemId, itemId)).get()?.data ?? null)
    : null;
  const topic = itemTopics(item)[0];
  return {
    itemId: item.id,
    interviewId: interview.id,
    title: c.title,
    kind: item.kind,
    difficulty: clamp(Math.round(item.difficulty), 1, 5) as Difficulty,
    status: item.status,
    score: item.status === "skipped" ? 0 : item.score == null ? null : Math.round(item.score * 100),
    prompt: c.kind === "coding" ? c.statement : c.prompt,
    options: c.kind === "mcq" ? c.options : null,
    choiceIndex: resp?.kind === "mcq" ? resp.choiceIndex : null,
    answerIndex: closed && inst.kind === "mcq" ? inst.answerIndex : null,
    attempt,
    resultLine: resultLine(item),
    topicLabel: topic ? (practiceTopic(topic)?.label ?? null) : null,
    explanation: cached,
  };
}

// ───────────────────────────── generation ─────────────────────────────

const ExplainSchema = z.object({
  keyIdea: z.string(),
  whatWentWrong: z.string(),
  steps: z.array(z.string()).max(8),
  pitfalls: z.array(z.string()).max(5),
  solutionCode: z.string(),
  modelAnswer: z.array(z.string()).max(8),
});

interface Facts {
  question: string;
  attempt: string;
  result: string;
  reference: { code: string; language: Language } | null;
  optimal: { time: string; space: string; approach: string } | null;
  hints: string[];
  answerKey: string[];
  firstFailure: string | null;
  /** all tests passed but slower than the target complexity */
  slowNote: string | null;
}

function gatherFacts(item: InterviewItem, interview: Interview): Facts {
  const c = item.content;
  const inst = item.instance;
  const ev = item.evaluation;
  const view = getReviewItem(interview.userId, item.id);
  const attempt = view.attempt?.text ?? (view.choiceIndex != null && view.options ? `Chose: ${view.options[view.choiceIndex] ?? "?"}` : "");
  const facts: Facts = {
    question: c.kind === "coding" ? `${c.title}\n${c.statement}` : c.kind === "mcq" ? `${c.prompt}\nOptions: ${c.options.map((o, i) => `(${String.fromCharCode(65 + i)}) ${o}`).join(" ")}` : c.prompt,
    attempt,
    result: view.resultLine ?? "",
    reference: null,
    optimal: null,
    hints: [],
    answerKey: [],
    firstFailure: null,
    slowNote: null,
  };
  if (inst.kind === "coding") {
    const problem = resolveCodingProblem(inst);
    if (problem) {
      facts.optimal = problem.optimal;
      facts.hints = problem.hints ?? [];
    }
    if (inst.problem?.referencePython) facts.reference = { code: inst.problem.referencePython, language: "python" };
    if (ev?.kind === "coding") {
      const fail = ev.run.tests.find((t) => t.status !== "passed" && !t.hidden);
      if (fail) facts.firstFailure = `input ${clip(fail.input, 160)} → expected ${clip(fail.expected, 80)}, got ${clip(fail.actual ?? fail.stderr ?? "", 80) || "nothing"}`;
      const measured = ev.complexity?.estimated;
      if (ev.run.total > 0 && ev.run.passed === ev.run.total && ev.efficiency < 0.8 && measured && measured !== "unknown") {
        facts.slowNote = `All tests pass, but your solution looks like ${measured} — the target is ${ev.optimalComplexity}.`;
      }
    }
  } else if (inst.kind === "mcq") {
    facts.answerKey = [`(${String.fromCharCode(65 + inst.answerIndex)}) ${inst.options[inst.answerIndex]}`, inst.explanation];
  } else {
    facts.answerKey = inst.rubric;
  }
  return facts;
}

function templateExplanation(item: InterviewItem, interview: Interview, f: Facts): Explanation {
  const kind = item.kind;
  let keyIdea = "";
  let whatWentWrong = "";
  let steps: string[] = [];
  let modelAnswer: string[] | null = null;
  if (kind === "coding") {
    keyIdea = f.optimal?.approach ? f.optimal.approach : "Work from a brute force to the key observation that removes the repeated work.";
    steps = [...f.hints, ...(f.optimal ? [`Aim for ${f.optimal.time} time and ${f.optimal.space} extra space.`] : [])].slice(0, 6);
    if (item.status === "skipped") whatWentWrong = "You skipped this one — read the key idea, then try it again from scratch.";
    else if (f.firstFailure) whatWentWrong = `${f.result}. A failing case: ${f.firstFailure}.`;
    else if (f.slowNote) whatWentWrong = f.slowNote;
    else if (f.result && !/^(\d+) of \1 tests passed$/.test(f.result)) whatWentWrong = `${f.result}.`;
  } else if (kind === "mcq") {
    keyIdea = f.answerKey[1] ?? "";
    modelAnswer = f.answerKey;
    whatWentWrong = f.attempt ? `${f.attempt}. The right answer is ${f.answerKey[0] ?? "shown below"}.` : "";
  } else {
    keyIdea = `A strong answer covers: ${f.answerKey.slice(0, 3).join("; ")}.`;
    modelAnswer = f.answerKey;
    const ev = item.evaluation;
    if (ev?.kind === "conceptual" && ev.missedPoints.length) whatWentWrong = `You didn't get to: ${ev.missedPoints.slice(0, 3).join("; ")}.`;
    steps = f.answerKey.map((p) => `Explain ${p.charAt(0).toLowerCase()}${p.slice(1)}`).slice(0, 5);
  }
  return {
    itemId: item.id,
    title: item.content.title,
    kind,
    difficulty: clamp(Math.round(item.difficulty), 1, 5) as Difficulty,
    keyIdea,
    whatWentWrong,
    steps,
    pitfalls: [],
    solution:
      f.reference && f.optimal
        ? { ...f.reference, time: f.optimal.time, space: f.optimal.space }
        : f.reference
          ? { ...f.reference, time: "", space: "" }
          : null,
    modelAnswer,
    similar: similarFor(item, interview),
    generatedBy: "template",
  };
}

async function aiExplanation(item: InterviewItem, interview: Interview, f: Facts): Promise<Explanation | null> {
  const language = getProfile(interview.userId).preferredLanguage;
  const needCode = item.kind === "coding" && !f.reference;
  const out = await chatJSON({
    name: "explanation",
    effort: "low",
    maxTokens: 2200,
    schema: ExplainSchema,
    system: [
      "You are Mira, a warm, precise interview coach. A candidate just missed a practice question and wants to learn from it.",
      "Write plainly, like a great mentor: short sentences, no fluff, no praise words, no markdown headings. Use normal notation (O(n log n), 10^5).",
      "keyIdea: the one insight that cracks the question, 40–90 words, readable aloud in under a minute.",
      "whatWentWrong: 1–3 sentences about THEIR attempt specifically (quote the failing case or the missing point); empty string if there's no attempt to judge.",
      "steps: 3–6 walkthrough steps of the solution. pitfalls: 2–4 common traps for this question.",
      needCode
        ? `solutionCode: a clean, correct reference solution in ${LANGUAGE_LABELS[language]} that reads stdin and writes stdout exactly as specified. No commentary outside code comments.`
        : "solutionCode: empty string.",
      item.kind === "coding" ? "modelAnswer: empty array." : "modelAnswer: 3–6 bullet points of a strong answer.",
    ].join("\n"),
    prompt: [
      `Question (${item.kind}, difficulty ${item.difficulty}/5):\n${clip(f.question, 3500)}`,
      f.optimal ? `Intended approach: ${f.optimal.approach} (time ${f.optimal.time}, space ${f.optimal.space})` : "",
      f.hints.length ? `Hints: ${f.hints.join(" | ")}` : "",
      f.reference ? `Reference solution (Python, correct):\n${clip(f.reference.code, 4000)}` : "",
      f.answerKey.length ? `Answer key: ${f.answerKey.join(" | ")}` : "",
      `Their attempt: ${f.attempt ? clip(f.attempt, 3000) : "(none — they skipped)"}`,
      f.result ? `Result: ${f.result}` : "",
      f.firstFailure ? `First failing visible test: ${f.firstFailure}` : "",
      f.slowNote ?? "",
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
  const base = templateExplanation(item, interview, f);
  const code = out.solutionCode.trim().replace(/^```[a-z+]*\s*/i, "").replace(/```\s*$/, "");
  return {
    ...base,
    keyIdea: clip(out.keyIdea, 900) || base.keyIdea,
    whatWentWrong: clip(out.whatWentWrong, 600),
    steps: out.steps.map((s) => clip(s, 400)).filter(Boolean),
    pitfalls: out.pitfalls.map((s) => clip(s, 300)).filter(Boolean),
    solution:
      base.solution ??
      (needCode && code
        ? { language, code: code.slice(0, 12_000), time: f.optimal?.time ?? "", space: f.optimal?.space ?? "" }
        : null),
    modelAnswer: item.kind === "coding" ? null : out.modelAnswer.length ? out.modelAnswer.map((s) => clip(s, 400)) : base.modelAnswer,
    generatedBy: "ai",
  };
}

/** Explanation for a closed item (cached after the first call). */
export async function explainItem(userId: string, itemId: string): Promise<Explanation> {
  const { item, interview } = loadOwnedItem(userId, itemId);
  if (item.status === "active") throw conflict("Finish or skip this question first — then we'll walk through it.");
  const cached = db.select().from(schema.itemExplanations).where(eq(schema.itemExplanations.itemId, itemId)).get();
  if (cached) return cached.data;

  const facts = gatherFacts(item, interview);
  let explanation: Explanation | null = null;
  if (llmEnabled()) {
    spendAi(userId, "explain", { burst: 6, everyMs: 20_000 });
    if (aiBudget(userId)) {
      try {
        explanation = await aiExplanation(item, interview, facts);
      } catch (err) {
        console.warn(`[prep] explanation failed for ${itemId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  const final = explanation ?? templateExplanation(item, interview, facts);
  // only cache the AI version — the template one is free to rebuild and may be upgraded later
  if (final.generatedBy === "ai") {
    db.insert(schema.itemExplanations).values({ itemId, userId, data: final }).onConflictDoNothing().run();
  }
  return final;
}

/** Self-reported review of a missed question ("knew" pushes it out, "shaky" brings it back tomorrow). */
export function markReviewed(userId: string, itemId: string, outcome: "knew" | "shaky"): void {
  const { item } = loadOwnedItem(userId, itemId);
  if (item.status === "active") throw conflict("This question is still in progress.");
  db.insert(schema.reviewMarks).values({ id: newId("rv_"), userId, itemId, outcome }).run();
}
