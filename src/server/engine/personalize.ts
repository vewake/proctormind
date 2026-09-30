import "server-only";
import { z } from "zod";
import { chatJSON, llmEnabled } from "@/server/llm";
import type { CodingProblem, ConceptualQuestion, McqCategory, Personalization } from "@/lib/types";
import {
  anchorCore,
  anchorMentioned,
  isMeaningful,
  matchReason,
  type Anchor,
  type CandidateProfile,
  type SimilarityResult,
} from "./similarity";
import { APTITUDE_CATEGORIES } from "./vocab";
import { errorMessage, timeboxed } from "./util";

/**
 * Resume-conditioned presentation. Coding statements (and optionally conceptual prompts) are
 * reframed by the LLM around one of the candidate's own projects/jobs, keeping the task identical;
 * everything is validated and falls back to the original text plus a deterministic reason.
 */

export const PERSONALIZE_TIMEOUT_MS = 8_000;

export interface Personalized {
  text: string;
  personalization: Personalization | null;
  /** project/company the story was set in, when reframed */
  anchor: string | null;
}

/** Deterministic, tag-based personalization (no rewrite). Null when the match isn't meaningful. */
export function reasonOnly(sim: SimilarityResult, cp: CandidateProfile): Personalization | null {
  if (!cp.hasResume || !isMeaningful(sim)) return null;
  const reason = matchReason(sim.matched, cp);
  return reason ? { reason, matchedTags: sim.matched.slice(0, 4), reframed: false } : null;
}

/** MCQs are never reframed; they only get a reason for resume-relevant (non-aptitude) categories. */
export function mcqPersonalization(category: McqCategory, sim: SimilarityResult, cp: CandidateProfile): Personalization | null {
  if (APTITUDE_CATEGORIES.includes(category)) return null;
  return reasonOnly(sim, cp);
}

/** Anchors most related to the item first; anchors already used in this interview go last. */
export function rankAnchors(cp: CandidateProfile, itemTags: string[], avoid: string[]): Anchor[] {
  const want = new Set(itemTags);
  const used = new Set(avoid.map((a) => a.toLowerCase()));
  return cp.anchors
    .map((a, i) => ({
      a,
      score:
        a.tags.filter((t) => want.has(t)).length +
        (a.kind === "project" ? 0.2 : 0) -
        (used.has(a.name.toLowerCase()) ? 5 : 0) -
        i * 0.01,
    }))
    .sort((x, y) => y.score - x.score)
    .map((x) => x.a);
}

function describeAnchors(anchors: Anchor[]): string {
  return anchors
    .map((a, i) => {
      const desc = a.description.replace(/\s+/g, " ").slice(0, 280);
      const tech = a.tech.length ? ` Tech: ${a.tech.slice(0, 8).join(", ")}.` : "";
      return `${i + 1}. ${a.name} (${a.kind === "project" ? "project" : "job"}) — ${desc || "no description"}.${tech}`;
    })
    .join("\n");
}

// ───────────── validation ─────────────

function numbersIn(s: string): string[] {
  return (s.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, ""));
}

const IO_HEADING = /^\s*(?:#{1,6}\s*)?\**\s*(?:input(?: format)?|output(?: format)?|constraints?|examples?|sample(?: input| output)?)\s*\**\s*:?\s*\**\s*$/im;
const IO_LABEL = /^\s*\**\s*(?:input|output)\s*\**\s*:/im;
const EXTRA_REQUIREMENT = /\b(?:also (?:print|output|return|report)|additionally|in addition,? (?:print|output|return)|as well as (?:print|output|return)ing?)\b/i;

/** The offered anchor the model says it used (fuzzy), else the one the text actually mentions. */
function findOffered(claimed: string, text: string, offered: Anchor[]): Anchor | undefined {
  const c = anchorCore(claimed);
  return (
    offered.find((a) => {
      const core = anchorCore(a.name);
      return c.length > 0 && (core === c || core.includes(c) || c.includes(core));
    }) ?? offered.find((a) => anchorMentioned(text, a.name))
  );
}

/**
 * Returns a rejection reason, or null when the rewrite is acceptable:
 * sane length, names a real anchor, adds no numbers / I/O sections / extra requirements.
 */
export function validateRewrite(opts: {
  original: string;
  rewritten: string;
  /** other text whose numbers may legitimately appear (formats, constraints) */
  reference: string;
  anchor: string;
  offered: Anchor[];
  maxRatio: number;
  minLength: number;
}): string | null {
  const { original, rewritten } = opts;
  const text = rewritten.trim();
  if (text.length < Math.max(opts.minLength, original.length * 0.5)) return "too short";
  if (text.length > original.length * opts.maxRatio + 300) return "too long";
  const offered = findOffered(opts.anchor, text, opts.offered);
  if (!offered) return `unknown anchor "${opts.anchor}"`;
  if (!anchorMentioned(text, offered.name)) return "anchor not mentioned";
  const allowed = new Set([...numbersIn(original), ...numbersIn(opts.reference), "0", "1", "2"]);
  const extra = numbersIn(text).filter((n) => !allowed.has(n));
  if (extra.length) return `introduced numbers ${extra.join(",")}`;
  if (text.includes("```") && !original.includes("```")) return "added code block";
  if ((IO_HEADING.test(text) && !IO_HEADING.test(original)) || (IO_LABEL.test(text) && !IO_LABEL.test(original))) {
    return "added I/O section";
  }
  if (EXTRA_REQUIREMENT.test(text) && !EXTRA_REQUIREMENT.test(original)) return "added a requirement";
  return null;
}

/** Reasons must talk about the candidate's experience — not the rewrite, and never the problem's id/title. */
function cleanReason(reason: string, anchor: Anchor, forbidden: string[]): string {
  const r = reason.replace(/\s+/g, " ").trim().replace(/^reason\s*:\s*/i, "");
  const lower = r.toLowerCase();
  const ok =
    r.length >= 8 &&
    r.length <= 200 &&
    /\byou(r)?\b/i.test(r) &&
    !/\b(fram|refram|rewrit|scenario|story|narrative|fits naturally)/i.test(r) &&
    !forbidden.some((f) => f && lower.includes(f.toLowerCase()));
  if (ok) return /[.!?]$/.test(r) ? r : `${r}.`;
  return anchor.kind === "project"
    ? `Reframed around ${anchor.name}, a project you built.`
    : `Reframed around your work at ${anchor.name}.`;
}

// ───────────── coding ─────────────

const CodingRewrite = z.object({
  anchor: z.string().describe("exact name of the project or company the story is set in"),
  statement: z.string().describe("the rewritten problem statement (markdown, no headings)"),
  reason: z.string().describe("one short sentence to the candidate, second person, why this problem was chosen for them"),
});

export async function personalizeCoding(
  problem: CodingProblem,
  sim: SimilarityResult,
  cp: CandidateProfile,
  avoidAnchors: string[],
): Promise<Personalized> {
  const original: Personalized = { text: problem.statement, personalization: reasonOnly(sim, cp), anchor: null };
  if (!cp.hasResume) return { ...original, personalization: null };
  if (!llmEnabled() || !isMeaningful(sim) || cp.anchors.length === 0) return original;

  const offered = rankAnchors(cp, [...sim.matched, ...problem.tags, ...problem.topics], avoidAnchors).slice(0, 3);
  const reference = [problem.inputFormat, problem.outputFormat, ...problem.constraints].join("\n");
  const prompt = `CANDIDATE'S PROJECTS / JOBS (pick the most natural fit):
${describeAnchors(offered)}

ORIGINAL PROBLEM STATEMENT:
<<<
${problem.statement}
>>>

FOR REFERENCE ONLY — shown to the candidate separately; do not restate or change:
Input format: ${problem.inputFormat}
Output format: ${problem.outputFormat}
Constraints: ${problem.constraints.join("; ")}

Rewrite the statement so the scenario is set inside ONE of the candidate's projects or jobs above.
Rules:
- The computational task must stay exactly the same: same inputs, same outputs, same meaning of every value, same edge-case behaviour.
- Do not add, drop or change any requirement. Do not include input/output format sections, constraints, examples, code or headings.
- Do not introduce any number that is not already in the original statement.
- Keep the variable names the original uses (e.g. n, k, nums).
- Name the project or company explicitly and write in second person ("In ShopEase, your order service receives …").
- Keep it about as long as the original (at most 1.5x). Inline markdown only.
Also return the anchor you used and a reason: one sentence (max 18 words) to the candidate about THEIR experience that makes this problem relevant — not about the rewrite, and without naming the problem — e.g. "Chosen because you built a Redis-backed cache at Acme."`;

  try {
    const out = await timeboxed(PERSONALIZE_TIMEOUT_MS, (signal) =>
      chatJSON({
        system:
          "You personalize coding-assessment problems. You rewrite only the narrative framing of a problem statement so it is set in the candidate's own project or job; the computational task stays identical. Reply with JSON only.",
        prompt,
        schema: CodingRewrite,
        name: "reframed_problem",
        effort: "low",
        maxTokens: 1500,
        temperature: 0.5,
        signal,
      }),
    );
    const rejection = validateRewrite({
      original: problem.statement,
      rewritten: out.statement,
      reference,
      anchor: out.anchor,
      offered,
      maxRatio: 2.2,
      minLength: 60,
    });
    if (rejection) {
      console.warn(`[engine] coding reframe for ${problem.id} rejected: ${rejection}`);
      return original;
    }
    const anchor = findOffered(out.anchor, out.statement, offered)!;
    return {
      text: out.statement.trim(),
      anchor: anchor.name,
      personalization: {
        reason: cleanReason(out.reason, anchor, [problem.id, problem.title]),
        matchedTags: sim.matched.slice(0, 4),
        reframed: true,
      },
    };
  } catch (err) {
    console.warn(`[engine] coding reframe for ${problem.id} failed, using original: ${errorMessage(err)}`);
    return original;
  }
}

// ───────────── conceptual ─────────────

const ConceptualRewrite = z.object({
  anchor: z.string().describe("exact name of the project or company the question refers to"),
  prompt: z.string().describe("the adapted question, second person, spoken style"),
  reason: z.string().describe("one short sentence to the candidate, second person, why this question was chosen"),
});

export async function personalizeConceptual(
  q: ConceptualQuestion,
  sim: SimilarityResult,
  cp: CandidateProfile,
  avoidAnchors: string[],
): Promise<Personalized> {
  const original: Personalized = { text: q.prompt, personalization: reasonOnly(sim, cp), anchor: null };
  if (!cp.hasResume) return { ...original, personalization: null };
  if (!llmEnabled() || !isMeaningful(sim) || cp.anchors.length === 0) return original;

  const offered = rankAnchors(cp, [...sim.matched, ...q.tags, ...q.topics], avoidAnchors).slice(0, 3);
  const prompt = `CANDIDATE'S PROJECTS / JOBS:
${describeAnchors(offered)}

ORIGINAL QUESTION:
<<<
${q.prompt}
>>>

KEY POINTS A GOOD ANSWER COVERS (grading stays the same, so the question must still call for all of them):
${q.rubric.map((r, i) => `${i + 1}. ${r}`).join("\n")}

Adapt the question so it is grounded in ONE of the candidate's projects or jobs above — e.g. "In your chat app you used WebSockets — how would you …". Keep what is being asked exactly the same so the same key points answer it. One to three sentences, second person, natural spoken style (a voice interviewer reads it aloud). Do not introduce numbers that are not in the original. No code, no lists.
Also return the anchor you used and a reason: one sentence (max 18 words) to the candidate about THEIR experience that makes this question relevant — not about the rewrite — e.g. "Because you used WebSockets for your chat app's live updates."`;

  try {
    const out = await timeboxed(PERSONALIZE_TIMEOUT_MS, (signal) =>
      chatJSON({
        system:
          "You adapt technical interview questions to the candidate's own experience without changing what is being asked. Reply with JSON only.",
        prompt,
        schema: ConceptualRewrite,
        name: "adapted_question",
        effort: "low",
        maxTokens: 800,
        temperature: 0.5,
        signal,
      }),
    );
    const rejection = validateRewrite({
      original: q.prompt,
      rewritten: out.prompt,
      reference: q.rubric.join("\n"),
      anchor: out.anchor,
      offered,
      maxRatio: 2.5,
      minLength: 30,
    });
    if (rejection) {
      console.warn(`[engine] conceptual adaptation for ${q.id} rejected: ${rejection}`);
      return original;
    }
    const anchor = findOffered(out.anchor, out.prompt, offered)!;
    return {
      text: out.prompt.trim(),
      anchor: anchor.name,
      personalization: { reason: cleanReason(out.reason, anchor, [q.id, q.title]), matchedTags: sim.matched.slice(0, 4), reframed: true },
    };
  } catch (err) {
    console.warn(`[engine] conceptual adaptation for ${q.id} failed, using original: ${errorMessage(err)}`);
    return original;
  }
}
