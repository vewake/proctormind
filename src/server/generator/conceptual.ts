import "server-only";
import { z } from "zod";
import { nanoid } from "nanoid";
import { chatJSON } from "../llm";
import { TAGS } from "@/lib/tags";
import { practiceTopic, rolePreset } from "@/lib/roles";
import type { ConceptualQuestion, Difficulty } from "@/lib/types";
import { candidateSummary, candidateTags, contextRole, pickAnchor, type StoryAnchor } from "./context";
import type { GenerationContext } from "./types";
import { canonicalTags, clip, errorMessage, isNearDuplicateTitle, log, secs, shuffled, unique } from "./util";

/*
 * Conceptual (spoken) questions: one fast LLM call. Seeded either on a concrete decision from the resume
 * (a project or job) or on a concept: one of the practice topic's concepts (ctx.topic), else one of the
 * role's example concepts. An explicit ctx.anchor always anchors on the resume; in practice (a topic is set)
 * the resume is never the anchor; otherwise a resume anchors ~30% of questions so the rest cover the role.
 * The engine calls this inline with a ~10 s timeout, so it stays a single low-effort call with structural
 * validation.
 */

/** Share of questions anchored on the resume when there is one and no practice topic. */
const RESUME_ANCHOR_CHANCE = 0.3;

const ConceptualSchema = z.object({
  title: z.string().describe("at most 6 words: the anchor plus the concept, e.g. 'ShopEase Row Locks vs Retries'"),
  prompt: z
    .string()
    .describe("ONE spoken question: 1–2 sentences, at most 40 words, a single ask, no markdown"),
  rubric: z.array(z.string()).describe("4–6 concrete points a strong answer covers (each gradeable, one sentence)"),
  followUps: z.array(z.string()).describe("2–4 short spoken follow-ups (one sentence each) — the extra angles go here"),
  topics: z.array(z.string()).describe("1–3 lowercase topics, e.g. 'caching', 'consistency'"),
  tags: z.array(z.string()).describe("2–6 tags from the allowed tag list"),
});

const DIFFICULTY_CONCEPTUAL: Record<Difficulty, string> = {
  1: "warm-up: explain what they built and one basic technology choice",
  2: "justify one design choice against a simple, concrete alternative",
  3: "a real trade-off against a concrete alternative, plus one failure mode",
  4: "scale (10x traffic or data): bottlenecks, consistency, and how they would measure it",
  5: "deep system-level trade-offs: distributed failure modes, consistency models, capacity reasoning",
};

/** The same ladder for a concept (no resume anchor). */
const DIFFICULTY_CONCEPT: Record<Difficulty, string> = {
  1: "warm-up: explain the core idea in plain words, with a simple example",
  2: "apply it to a small concrete scenario and say why it matters",
  3: "a real trade-off or a common failure mode, and how to tell which one they are facing",
  4: "reason about scale, edge cases or measurement: when does the usual answer stop holding",
  5: "deep: justify the mechanism, subtle interactions between ideas, and how an expert would decide",
};

/** Recently used concept seeds per user (process-local), so consecutive questions cover different ideas. */
const conceptMemory = ((globalThis as unknown as { __pmGenConcepts?: Map<string, string[]> }).__pmGenConcepts ??= new Map<
  string,
  string[]
>());

/** What the question is seeded on: a resume anchor, or a concept of the practice topic / the role. */
type Seed = { kind: "anchor"; anchor: StoryAnchor } | { kind: "concept"; concept: string; source: string };

function pickConcept(ctx: GenerationContext): { concept: string; source: string } | null {
  const topic = ctx.topic ? practiceTopic(ctx.topic) : null;
  const preset = rolePreset(contextRole(ctx));
  const concepts = topic?.concepts?.length ? topic.concepts : preset.exampleConcepts;
  if (concepts.length === 0) return null;
  const recent = conceptMemory.get(ctx.userId) ?? [];
  const seen = ctx.avoidTitles.map((t) => t.toLowerCase());
  const fresh = concepts.filter((c) => !recent.includes(c) && !seen.some((t) => t.includes(c.toLowerCase())));
  const concept = shuffled(fresh.length ? fresh : concepts)[0];
  conceptMemory.set(ctx.userId, [concept, ...recent.filter((c) => c !== concept)].slice(0, 8));
  return { concept, source: topic?.concepts?.length ? topic.label : preset.label };
}

function pickSeed(ctx: GenerationContext): Seed | null {
  const explicit = Boolean(ctx.anchor?.trim());
  const tryResume = explicit || (!ctx.topic && Math.random() < RESUME_ANCHOR_CHANCE);
  if (tryResume) {
    const anchor = pickAnchor(ctx, "conceptual");
    if (anchor) return { kind: "anchor", anchor };
  }
  const c = pickConcept(ctx);
  if (c) return { kind: "concept", ...c };
  const anchor = explicit ? null : pickAnchor(ctx, "conceptual");
  return anchor ? { kind: "anchor", anchor } : null;
}

const CONCEPTUAL_SYSTEM = `You are a senior engineer interviewing a candidate by voice. You write ONE focused question that tests real
understanding, not recall, and that the candidate can answer out loud in about two minutes.
- The prompt is 1–2 short sentences, at most 40 words, with a SINGLE ask. Good: "You used MongoDB for ShopEase's orders — why not
  PostgreSQL?" or "In LogLens, how do you stop one noisy request id from exhausting the consumer's memory?". Bad: a paragraph
  that sets up a scenario and then asks three things. Put every extra angle (scale, failure modes, alternatives) in followUps.
- Anchor it on the ONE item named below: either a project, job or skill (ask about a concrete decision or mechanism in
  it), or a concept (ask about it through a one-line scenario from the target role's day-to-day work; connect it to the
  candidate's stack only where that is natural).
- Spoken aloud: plain words, no markdown, no lists, no code, no numbers-heavy setups.
- Title: at most 6 words, naming the anchor (if any) and the concept (never "Question for …").
- The rubric lists 4–6 specific, technically correct POSITIVE points a strong answer makes (not "communicates clearly", and
  never anti-patterns such as "Weak: …", "Avoid …" or "Red flag: …") so an answer can be graded against it.`;

/** Rubric items are gradeable positive points; anti-pattern notes ("Weak: …") would show up as "missed". */
const ANTI_PATTERN = /^\W*(weak|bad|avoid|red[\s-]*flags?|poor|don'?t|do not|pitfall|anti-?pattern|common mistake)\b/i;

export interface ConceptualReport {
  ok: boolean;
  title: string | null;
  anchor: string | null;
  reason: string | null;
  ms: number;
}

function problemWith(q: z.infer<typeof ConceptualSchema>): string | null {
  const words = q.prompt.trim().split(/\s+/).length;
  if (q.prompt.trim().length < 30 || words < 7) return "prompt too short";
  if (words > 55) return `prompt too long (${words} words)`;
  const titleWords = q.title.trim().split(/\s+/).length;
  if (q.title.trim().length < 3 || titleWords > 8) return `bad title (${titleWords} words)`;
  if (/^question\b/i.test(q.title.trim())) return "generic title";
  const rubric = q.rubric.filter((r) => r.trim().length >= 8);
  if (rubric.length < 3) return `rubric has ${rubric.length} usable points`;
  if (q.followUps.filter((f) => f.trim().length >= 8).length < 1) return "no follow-ups";
  return null;
}

export async function generateConceptualDetailed(
  ctx: GenerationContext,
): Promise<{ question: ConceptualQuestion | null; report: ConceptualReport }> {
  const t0 = Date.now();
  const seed = pickSeed(ctx);
  const anchor = seed?.kind === "anchor" ? seed.anchor : null;
  const report: ConceptualReport = {
    ok: false,
    title: null,
    anchor: seed ? (seed.kind === "anchor" ? seed.anchor.name : `concept: ${seed.concept}`) : null,
    reason: null,
    ms: 0,
  };
  const roleLabel = ctx.targetRole?.trim() || rolePreset(contextRole(ctx)).label;
  const fail = (reason: string) => {
    report.reason = reason;
    report.ms = Date.now() - t0;
    log(`conceptual failed ${secs(report.ms)}: ${clip(reason, 300)}`);
    return { question: null, report };
  };
  try {
    const avoid = ctx.avoidTitles.slice(0, 25);
    const q = await chatJSON({
      system: CONCEPTUAL_SYSTEM,
      prompt: [
        `Difficulty ${ctx.difficulty}/5 — ${(anchor ? DIFFICULTY_CONCEPTUAL : DIFFICULTY_CONCEPT)[ctx.difficulty]}.`,
        ``,
        `CANDIDATE`,
        candidateSummary(ctx),
        seed?.kind === "anchor"
          ? `Anchor the question on this (${seed.anchor.kind}): ${seed.anchor.text}`
          : seed?.kind === "concept"
            ? `Ask about this concept (${seed.source}): ${seed.concept}. Frame it for a ${roleLabel}; do not build it around the candidate's own projects.`
            : `Ask about a core concept of the "${roleLabel}" role.`,
        ...(avoid.length ? [`Do not repeat these (already asked): ${avoid.join(" | ")}`] : []),
        ``,
        `ALLOWED TAGS: ${TAGS.join(", ")}`,
      ].join("\n"),
      schema: ConceptualSchema,
      name: "conceptual_question",
      effort: "low",
      maxTokens: 3000,
      temperature: 0.7,
    });
    report.title = q.title.trim();
    const bad = problemWith(q);
    if (bad) return fail(bad);
    if (isNearDuplicateTitle(q.title, ctx.avoidTitles)) return fail(`title "${q.title}" duplicates a seen one`);
    const topicTags = ctx.topic ? (practiceTopic(ctx.topic)?.tags ?? []) : [];
    const tags = canonicalTags([...q.tags, ...(anchor?.tags ?? []), ...topicTags]);
    const rubric = q.rubric.map((r) => r.trim().replace(/^[-*•\d.)\s]+/, "")).filter((r) => r.length >= 8 && !ANTI_PATTERN.test(r));
    if (rubric.length < 3) return fail(`rubric has ${rubric.length} positive points`);
    const question: ConceptualQuestion = {
      id: `gen:${nanoid(12)}`,
      kind: "conceptual",
      title: q.title.trim(),
      difficulty: ctx.difficulty,
      topics: unique(q.topics.map((t) => t.trim().toLowerCase()).filter(Boolean)).slice(0, 3),
      tags: (tags.length ? tags : candidateTags(ctx).slice(0, 4)).slice(0, 8),
      prompt: q.prompt.trim(),
      rubric: rubric.slice(0, 6),
      followUps: q.followUps.map((f) => f.trim()).filter((f) => f.length >= 8).slice(0, 4),
    };
    report.ok = true;
    report.ms = Date.now() - t0;
    log(`conceptual ok ${secs(report.ms)} d${ctx.difficulty} "${question.title}"${report.anchor ? ` (${report.anchor})` : ""}`);
    return { question, report };
  } catch (err) {
    return fail(`error: ${errorMessage(err)}`);
  }
}
