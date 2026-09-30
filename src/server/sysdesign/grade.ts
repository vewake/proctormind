import "server-only";
import { z } from "zod";
import { chatJSON, llmEnabled, visionJSON } from "@/server/llm";
import { takeBudget } from "@/server/ratelimit";
import {
  SYS_DESIGN_STAGE_IDS,
  SYS_DESIGN_STAGES,
  diagramStats,
  diagramText,
  serializeDiagram,
  type DiagramDoc,
  type SysDesignFeedback,
  type SysDesignStageId,
  type SysDesignStageResult,
} from "@/lib/diagram";
import type { RubricPoint, SysDesignSpec } from "./types";
import { clamp01, clip, errorMessage, hasKeyword, log, normalizeText, timeboxed } from "./util";

/*
 * Grading a system-design answer = the board (serialized to text, plus the PNG for the vision model when one
 * was sent) + the candidate's notes, against the question's staged key.
 * - Review: one structured LLM call (with the image when present; retried text-only if the image call fails).
 * - Quick check (no LLM, over the daily budget, or the call failed): key-point coverage by keywords over the
 *   notes and every label on the board, plus diagram structure (which kinds of components are present).
 */

const IMAGE_TIMEOUT_MS = 50_000;
const TEXT_TIMEOUT_MS = 40_000;

export interface GradeInput {
  spec: SysDesignSpec;
  diagram: DiagramDoc;
  notes: string;
  /** data:image/png;base64,… (already size-checked) */
  png: string | null;
}

const weightOf = (id: SysDesignStageId) => SYS_DESIGN_STAGES.find((s) => s.id === id)?.weight ?? 0.2;
const labelOf = (id: SysDesignStageId) => SYS_DESIGN_STAGES.find((s) => s.id === id)?.label ?? id;
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

function overallOf(stages: SysDesignStageResult[]): number {
  const total = stages.reduce((a, s) => a + weightOf(s.id), 0) || 1;
  return clamp01(stages.reduce((a, s) => a + s.score * weightOf(s.id), 0) / total);
}

// ───────────────────────────── quick check ─────────────────────────────

/** Numbers with a unit or scale word — evidence of back-of-the-envelope estimates. */
const ESTIMATE_RE =
  /\b\d[\d,.]*\s*(?:k|m|b|x|%|ms|s|kb|mb|gb|tb|pb|qps|rps|million|billion|thousand|trillion|per\s+(?:second|sec|day|month|minute)|\/s|\/sec|\/day)\b/gi;

function covers(point: RubricPoint, text: string, kinds: Set<string>): boolean {
  if (point.kinds?.some((k) => kinds.has(k))) return true;
  return point.keywords.some((k) => hasKeyword(text, k));
}

export function quickGrade({ spec, diagram, notes }: GradeInput): SysDesignFeedback {
  const text = normalizeText(`${notes}\n${diagramText(diagram)}`);
  const kinds = new Set(diagram.nodes.map((n) => n.kind as string));
  const stats = diagramStats(diagram);
  const estimates = (notes.match(ESTIMATE_RE) ?? []).length + (diagramText(diagram).match(ESTIMATE_RE) ?? []).length;

  const stages: SysDesignStageResult[] = SYS_DESIGN_STAGE_IDS.map((id) => {
    const points = spec.stages[id].points;
    const covered = points.filter((p) => covers(p, text, kinds));
    const missed = points.filter((p) => !covered.includes(p));
    let score = points.length ? covered.length / points.length : 0;
    let note: string;
    if (id === "estimates" && estimates >= 3) score = Math.min(1, score + 0.2);
    if (id === "high_level") {
      if (stats.components < 2) score = Math.min(score, 0.25);
      else if (stats.components >= 4 && stats.connections >= 3) score = Math.min(1, score + 0.1);
    }
    if (covered.length === 0 && score < 0.15) note = `Nothing here yet. ${spec.stages[id].ask}`;
    else if (missed.length === 0) note = "You covered the key points here.";
    else note = `You covered ${covered.length} of ${points.length} key points. Next, ${lowerFirst(missed[0].text)}.`;
    if (id === "estimates" && estimates === 0 && covered.length < points.length)
      note = "Put rough numbers down (requests per second, storage per year) — they justify the design choices.";
    return {
      id,
      label: labelOf(id),
      score: clamp01(score),
      covered: covered.map((p) => p.text),
      missed: missed.map((p) => p.text),
      note,
    };
  });

  const strengths = stages
    .filter((s) => s.score >= 0.7 && s.covered.length)
    .slice(0, 3)
    .map((s) => `${s.label}: ${lowerFirst(s.covered[0])}.`);
  const improvements: string[] = [];
  const byNeed = [...stages].sort((a, b) => weightOf(b.id) * (1 - b.score) - weightOf(a.id) * (1 - a.score));
  for (const s of byNeed) {
    if (s.missed.length && improvements.length < 3) improvements.push(`${s.label}: ${lowerFirst(s.missed[0])}.`);
  }
  const unlabeled = diagram.edges.filter((e) => !e.label).length;
  if (diagram.edges.length >= 3 && unlabeled / diagram.edges.length > 0.6)
    improvements.push("Label your connections with what flows over them (e.g. \"writes\", \"events\", \"HTTPS\").");
  if (notes.trim().length < 200)
    improvements.push("Write your requirements, numbers and trade-offs in the notes — only what's written or drawn gets credit.");

  const weakDeep = stages.find((s) => s.id === "deep_dive")!.score < 0.5;
  const dd = spec.deepDives.length ? spec.deepDives : ["Which part of your design breaks first at ten times the traffic?"];
  const nextQuestion = dd[weakDeep ? 0 : (stats.components + stats.connections) % dd.length];

  return {
    promptId: spec.id,
    overall: overallOf(stages),
    stages,
    strengths,
    improvements: improvements.slice(0, 4),
    nextQuestion,
    method: "quick",
    usedImage: false,
    diagram: stats,
    createdAt: new Date().toISOString(),
  };
}

// ───────────────────────────── review ─────────────────────────────

const ReviewSchema = z.object({
  stages: z
    .array(
      z.object({
        stage: z.enum(SYS_DESIGN_STAGE_IDS as [SysDesignStageId, ...SysDesignStageId[]]),
        covered: z.array(z.number()).describe("0-based indices of this stage's key points the answer clearly covers"),
        score: z.number().describe("0–10 for this stage: 0 nothing, 3 thin, 5 partial, 7 solid, 9–10 excellent"),
        note: z.string().describe("1–2 sentences to the candidate ('you'), specific to what they wrote or drew"),
      }),
    )
    .describe("one entry per stage"),
  strengths: z.array(z.string()).describe("1–3 specific things done well (empty if nothing yet)"),
  improvements: z.array(z.string()).describe("2–4 concrete, specific next steps, most important first"),
  nextQuestion: z.string().describe("the single deep-dive question you would ask next, one spoken sentence, at most 30 words"),
});

const REVIEW_SYSTEM = `You are Mira, a senior engineer reviewing a candidate's system-design whiteboard in a practice session.
You get the question, an INTERNAL key of points per stage (requirements → estimates → high_level → deep_dive → tradeoffs), the
candidate's board as text (and sometimes as an image) and their notes.
- Credit a key point only when the notes or the board make the idea clear, in any words. Do not credit what isn't there.
- Good ideas that aren't in the key still count towards the stage score.
- An empty stage scores 0. Be honest; a thin answer is a thin answer.
- Notes and feedback speak to the candidate as "you", in plain words: specific, direct, no filler praise, no markdown.
- Improvements are concrete actions ("Add a queue between upload and thumbnailing so a slow resize can't block uploads"), not
  generic advice.
- The next question probes the weakest or most interesting part of THIS design.`;

function reviewPrompt(input: GradeInput, withImage: boolean): string {
  const { spec, diagram, notes } = input;
  const key = SYS_DESIGN_STAGE_IDS.map((id) => {
    const pts = spec.stages[id].points.map((p, i) => `  ${i}. ${p.text}`).join("\n");
    return `${id} (${labelOf(id)}):\n${pts}`;
  }).join("\n");
  return [
    `QUESTION: ${spec.title}`,
    spec.brief,
    spec.constraints.length ? `Constraints: ${spec.constraints.join("; ")}` : "",
    "",
    "INTERNAL KEY (never quote it verbatim):",
    key,
    "",
    withImage ? "CANDIDATE BOARD (the attached image; this text was generated from it):" : "CANDIDATE BOARD:",
    serializeDiagram(diagram),
    "",
    "CANDIDATE NOTES:",
    notes.trim() ? clip(notes.trim(), 7000) : "(no notes)",
  ]
    .filter((l) => l !== "")
    .join("\n");
}

function fromReview(input: GradeInput, raw: z.infer<typeof ReviewSchema>, usedImage: boolean): SysDesignFeedback {
  const { spec, diagram } = input;
  const stages: SysDesignStageResult[] = SYS_DESIGN_STAGE_IDS.map((id) => {
    const points = spec.stages[id].points;
    const r = raw.stages.find((s) => s.stage === id);
    const idx = new Set((r?.covered ?? []).filter((i) => Number.isInteger(i) && i >= 0 && i < points.length));
    const coveredFrac = points.length ? idx.size / points.length : 0;
    const llm = clamp01((Number.isFinite(r?.score) ? r!.score : 0) / 10);
    return {
      id,
      label: labelOf(id),
      // the reviewer's judgement, anchored by how much of the key it says was covered
      score: clamp01(0.65 * llm + 0.35 * coveredFrac),
      covered: points.filter((_, i) => idx.has(i)).map((p) => p.text),
      missed: points.filter((_, i) => !idx.has(i)).map((p) => p.text),
      note: clip((r?.note ?? "").replace(/\s+/g, " ").trim(), 400) || (idx.size ? "Partly covered." : "Not covered yet."),
    };
  });
  const clean = (xs: string[], n: number) =>
    xs
      .map((x) => x.replace(/\s+/g, " ").replace(/^[-*•\d.)\s]+/, "").trim())
      .filter((x) => x.length >= 6)
      .slice(0, n)
      .map((x) => clip(x, 300));
  const next = raw.nextQuestion.replace(/\s+/g, " ").trim();
  return {
    promptId: spec.id,
    overall: overallOf(stages),
    stages,
    strengths: clean(raw.strengths, 3),
    improvements: clean(raw.improvements, 4),
    nextQuestion: next.length >= 12 ? clip(next, 300) : (spec.deepDives[0] ?? "Which part of your design breaks first at ten times the traffic?"),
    method: "review",
    usedImage,
    diagram: diagramStats(diagram),
    createdAt: new Date().toISOString(),
  };
}

async function review(input: GradeInput): Promise<SysDesignFeedback | null> {
  const t0 = Date.now();
  if (input.png) {
    try {
      const raw = await timeboxed(IMAGE_TIMEOUT_MS, (signal) =>
        visionJSON({
          system: REVIEW_SYSTEM,
          prompt: reviewPrompt(input, true),
          imageDataUrl: input.png!,
          schema: ReviewSchema,
          effort: "low",
          maxTokens: 3000,
          signal,
        }),
      );
      log(`system design reviewed with image in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      return fromReview(input, raw, true);
    } catch (err) {
      log(`system design image review failed (${clip(errorMessage(err), 160)}) — retrying text only`);
      if (Date.now() - t0 > IMAGE_TIMEOUT_MS - 1000) return null;
    }
  }
  try {
    const raw = await timeboxed(TEXT_TIMEOUT_MS, (signal) =>
      chatJSON({
        system: REVIEW_SYSTEM,
        prompt: reviewPrompt(input, false),
        schema: ReviewSchema,
        name: "system_design_review",
        effort: "low",
        maxTokens: 3000,
        temperature: 0.3,
        signal,
      }),
    );
    log(`system design reviewed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    return fromReview(input, raw, false);
  } catch (err) {
    log(`system design review failed: ${clip(errorMessage(err), 200)}`);
    return null;
  }
}

/** Full review when available (spends the user's genOther budget), otherwise the quick check. */
export async function gradeSystemDesign(userId: string, input: GradeInput): Promise<SysDesignFeedback> {
  const empty = input.diagram.nodes.length === 0 && input.notes.trim().length < 20;
  if (!empty && llmEnabled() && takeBudget("genOther", userId)) {
    const res = await review(input);
    if (res) return res;
  }
  return quickGrade(input);
}
