import "server-only";
import { z } from "zod";
import { chatJSON, llmEnabled } from "@/server/llm";
import { generateConceptual, generationAvailable, type GenerationContext } from "@/server/generator";
import { TAGS, isTag } from "@/lib/tags";
import { EXPERIENCE_LEVELS, type ConceptualQuestion, type Difficulty } from "@/lib/types";
import { fisherInformation, itemParams, thetaToDifficulty } from "./irt";
import { anchorMentioned, type Anchor, type CandidateProfile } from "./similarity";
import type { ResumeSetEntry } from "./state";
import { clamp, errorMessage, timeboxed, unique, unitHash } from "./util";

/**
 * Resume deep-dive questions. At interview creation we generate the whole set in parallel
 * (one question per slot + one spare, spread around the prior difficulty, each anchored on a
 * different project/job). Selection at each `next` then picks the most informative unused one at
 * the current θ, so the deep-dive still adapts.
 *
 * Order of preference per question: generator agent (`generateConceptual`) → our own prompt → none
 * (the slot later falls back to a bank question with a templated resume hook).
 */

const GENERATOR_TIMEOUT_MS = 10_000;
const OWN_TIMEOUT_MS = 8_000;
/** Hard wall for the whole set so interview creation never hangs. */
const SET_DEADLINE_MS = 14_000;

const DIFFICULTY_BRIEF: Record<Difficulty, string> = {
  1: "warm-up: have them explain what they built and one basic technology choice",
  2: "have them justify one design choice against a simple alternative",
  3: "probe a real trade-off against a concrete alternative, plus one failure mode",
  4: "push on scale (10x traffic or data), bottlenecks, consistency and how they would measure it",
  5: "deep system-level trade-offs: distributed failure modes, consistency models, capacity reasoning",
};

/** Distinct angles so questions about the same project don't overlap. */
const ANGLES = [
  "the core technology choice and the alternative they rejected",
  "what breaks first at 10x traffic or data, and how they would find out",
  "a failure mode or bug they hit (or would hit) and how they debugged or would prevent it",
  "the data model / API design and its trade-offs",
  "correctness under concurrency, consistency or retries",
  "how they tested, measured or monitored it",
  "security, auth or abuse concerns",
  "what they would redesign if starting over today",
  "performance: the hot path and how they would optimize it",
];

/** Difficulties spread around the target: d, d+1, d-1, d+1, d, d+2, … (clipped to 1..5). */
export function spreadDifficulties(target: Difficulty, n: number): Difficulty[] {
  const pattern = [0, 1, -1, 1, 0, 2, -1, 0, 1];
  return Array.from({ length: n }, (_, i) => clamp(target + pattern[i % pattern.length], 1, 5) as Difficulty);
}

export async function buildResumeSet(opts: {
  count: number;
  cp: CandidateProfile;
  base: Omit<GenerationContext, "difficulty" | "focusTags">;
  theta: number;
  /** used to build stable ids */
  key: string;
}): Promise<ResumeSetEntry[]> {
  const { cp } = opts;
  if (!cp.hasResume) return [];
  const started = Date.now();
  const n = Math.min(opts.count + 1, 9);
  const difficulties = spreadDifficulties(thetaToDifficulty(opts.theta), n);
  const anchors = orderedAnchors(cp);
  let useGenerator = false;
  try {
    useGenerator = await generationAvailable("conceptual");
  } catch (err) {
    console.warn(`[engine] generationAvailable failed: ${errorMessage(err)}`);
  }
  if (!useGenerator && !llmEnabled()) return [];

  const plan = Array.from({ length: n }, (_, i) => ({
    anchor: anchors.length ? anchors[i % anchors.length] : null,
    angle: ANGLES[i % ANGLES.length],
  }));

  const one = async (i: number): Promise<ResumeSetEntry | null> => {
    const { anchor, angle } = plan[i];
    const difficulty = difficulties[i];
    const focusTags = unique([...(anchor?.tags ?? []), ...cp.focusTags, ...cp.topTags]).slice(0, 8);
    if (useGenerator) {
      try {
        const q = await timeboxed(GENERATOR_TIMEOUT_MS, () => generateConceptual({ ...opts.base, difficulty, focusTags }));
        if (q && validQuestion(q)) {
          return { question: q, source: "generator", anchor: mentionedAnchor(q.prompt, cp) ?? anchor?.name ?? null, reason: null };
        }
      } catch (err) {
        console.warn(`[engine] generateConceptual failed: ${errorMessage(err)}`);
      }
    }
    const remaining = SET_DEADLINE_MS - (Date.now() - started);
    if (!llmEnabled() || remaining < 3_000) return null;
    return generateOwn({
      cp,
      anchor,
      angle,
      avoid: plan
        .filter((p, j) => j !== i && p.anchor === anchor)
        .map((p) => p.angle),
      otherAnchors: anchors.filter((a) => a !== anchor).map((a) => a.name),
      difficulty,
      targetRole: opts.base.targetRole,
      level: EXPERIENCE_LEVELS[opts.base.experienceLevel],
      id: `gen:${opts.key}-${i + 1}`,
      timeoutMs: Math.min(OWN_TIMEOUT_MS, remaining),
    });
  };

  const results = await Promise.all(Array.from({ length: n }, (_, i) => one(i)));
  const seen = new Set<string>();
  return results.filter((r): r is ResumeSetEntry => {
    if (!r) return false;
    const k = r.question.prompt.toLowerCase().replace(/\W+/g, " ").slice(0, 80);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Projects first (they're the candidate's own decisions), then jobs. */
function orderedAnchors(cp: CandidateProfile): Anchor[] {
  return [...cp.anchors.filter((a) => a.kind === "project"), ...cp.anchors.filter((a) => a.kind === "experience")];
}

function mentionedAnchor(text: string, cp: CandidateProfile): string | null {
  return cp.anchors.find((a) => anchorMentioned(text, a.name))?.name ?? null;
}

function validQuestion(q: ConceptualQuestion): boolean {
  return (
    typeof q.prompt === "string" &&
    q.prompt.trim().length >= 20 &&
    Array.isArray(q.rubric) &&
    q.rubric.filter((r) => r.trim()).length >= 2
  );
}

const OwnQuestion = z.object({
  title: z.string().describe("3-6 word title"),
  anchor: z.string().describe("exact name of the project or company the question is about"),
  prompt: z.string().describe("the question, second person, one or two sentences, natural spoken style"),
  rubric: z.array(z.string()).describe("4-6 concise, checkable key points a strong answer covers"),
  followUps: z.array(z.string()).describe("2-3 short follow-up questions"),
  tags: z.array(z.string()).describe("relevant tags, only from the allowed list"),
  reason: z.string().describe("one short sentence to the candidate, second person, why this was asked"),
});

async function generateOwn(o: {
  cp: CandidateProfile;
  anchor: Anchor | null;
  /** the aspect this question must probe */
  angle: string;
  /** aspects other questions about the same anchor cover */
  avoid: string[];
  otherAnchors: string[];
  difficulty: Difficulty;
  targetRole: string;
  level: string;
  id: string;
  timeoutMs: number;
}): Promise<ResumeSetEntry | null> {
  const a = o.anchor;
  const skills = [...o.cp.evidence.values()]
    .flat()
    .filter((e) => e.source === "skill")
    .map((e) => e.label);
  const focus = a
    ? `FOCUS ON: ${a.name} (${a.kind === "project" ? "project" : "job"}) — ${a.description.replace(/\s+/g, " ").slice(0, 400)}${a.tech.length ? `. Tech: ${a.tech.join(", ")}` : ""}`
    : `FOCUS ON: their strongest skills — ${unique(skills).slice(0, 10).join(", ")}`;
  const prompt = `Candidate is interviewing for: ${o.targetRole} (${o.level}).
${focus}
ANGLE FOR THIS QUESTION: ${o.angle}.
${o.avoid.length ? `Other questions about the same project already cover: ${o.avoid.join("; ")} — stay off those.` : ""}
${o.otherAnchors.length ? `Other questions cover: ${o.otherAnchors.slice(0, 6).join(", ")} — do not drift into those.` : ""}
Candidate's skills: ${unique(skills).slice(0, 15).join(", ") || "not listed"}.

Write ONE resume deep-dive interview question at difficulty ${o.difficulty}/5 — ${DIFFICULTY_BRIEF[o.difficulty]}.
It must probe a real engineering decision they made, naming the project/company and the concrete technology, e.g.
"You used MongoDB for ShopEase's orders — why not Postgres, and what would change at 10x traffic?"
It is asked aloud by a voice interviewer: at most two sentences and one question mark or two, answerable in 2-4 minutes, no code, no speaker label.
Rubric: 4-6 specific points a strong answer would cover (not generic advice).
Reason: at most 15 words, addressed to the candidate, about THEIR experience (e.g. "Because you chose Redis for ShopEase's inventory reads."), not about the question itself.
Allowed tags: ${TAGS.filter((t) => !["quantitative", "logical", "verbal"].includes(t)).join(", ")}.`;

  try {
    const out = await timeboxed(o.timeoutMs, (signal) =>
      chatJSON({
        system:
          "You are a senior engineer preparing a resume deep-dive interview. You ask sharp, specific questions about decisions the candidate actually made. Reply with JSON only.",
        prompt,
        schema: OwnQuestion,
        name: "resume_question",
        effort: "low",
        maxTokens: 1200,
        temperature: 0.7,
        signal,
      }),
    );
    const promptText = stripSpeaker(out.prompt);
    const rubric = out.rubric.map((r) => r.trim()).filter(Boolean).slice(0, 6);
    const followUps = out.followUps.map((f) => f.trim()).filter(Boolean).slice(0, 3);
    if (promptText.length < 20 || promptText.length > 700 || rubric.length < 3) {
      console.warn(`[engine] own resume question rejected (prompt ${promptText.length} chars, ${rubric.length} rubric points)`);
      return null;
    }
    const tags = unique(out.tags.map((t) => t.trim().toLowerCase()).filter(isTag));
    const anchorName = mentionedAnchor(promptText, o.cp) ?? a?.name ?? null;
    const reason = stripSpeaker(out.reason);
    const question: ConceptualQuestion = {
      id: o.id,
      kind: "conceptual",
      title: out.title.trim().slice(0, 80) || (anchorName ? `Deep-dive: ${anchorName}` : "Resume deep-dive"),
      difficulty: o.difficulty,
      topics: tags.slice(0, 4),
      tags: tags.length ? tags : (a?.tags ?? []).slice(0, 4),
      prompt: promptText,
      rubric,
      followUps: followUps.length ? followUps : ["What would you do differently if you built it again today?"],
    };
    return {
      question,
      source: "engine",
      anchor: anchorName,
      reason: reason.length >= 8 && reason.length <= 220 && /\byou(r)?\b/i.test(reason) ? withPeriod(reason) : null,
    };
  } catch (err) {
    console.warn(`[engine] own resume question failed: ${errorMessage(err)}`);
    return null;
  }
}

/** Drop speaker labels / wrapping quotes the model sometimes adds ("Interviewer: …"). */
function stripSpeaker(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:\*\*)?(?:interviewer|question|q|reason)\s*(?:\*\*)?\s*[:\-–]\s*/i, "")
    .replace(/^["“](.*)["”]$/, "$1")
    .trim();
}

function withPeriod(s: string): string {
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

const STOPWORDS = new Set(
  "about after again also and any are because been before being both but can could did does doing done each every from have having how into its just like more most much other over same should some such than that the their them then there these they this those through very was were what when where which while who why will with would you your yours".split(" "),
);

function contentWords(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !STOPWORDS.has(w)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Pick the next resume question: most informative at θ, while spreading across projects/jobs and
 * avoiding overlap with what was already asked (parallel generation can produce near-duplicates).
 */
export function pickFromResumeSet(
  set: ResumeSetEntry[],
  usedIds: Set<string>,
  theta: number,
  seed: number,
  history: { anchorsUsed: string[]; askedPrompts: string[] } = { anchorsUsed: [], askedPrompts: [] },
): { entry: ResumeSetEntry; normInfo: number; score: number } | null {
  const unused = set.map((entry, i) => ({ entry, i })).filter((x) => !usedIds.has(x.entry.question.id));
  if (unused.length === 0) return null;
  const infos = unused.map(({ entry }) => {
    const { a, b } = itemParams("conceptual", entry.question.difficulty);
    return fisherInformation(theta, a, b);
  });
  const maxInfo = Math.max(...infos) || 1;
  const used = new Set(history.anchorsUsed.map((a) => a.toLowerCase()));
  const freshAnchorAvailable = unused.some(({ entry }) => entry.anchor && !used.has(entry.anchor.toLowerCase()));
  const asked = history.askedPrompts.map(contentWords);
  const scored = unused.map(({ entry, i }, k) => {
    const normInfo = infos[k] / maxInfo;
    const words = contentWords(entry.question.prompt);
    const overlap = asked.reduce((m, a) => Math.max(m, jaccard(words, a)), 0);
    const repeatAnchor = freshAnchorAvailable && entry.anchor !== null && used.has(entry.anchor.toLowerCase());
    const score =
      0.6 * normInfo +
      0.15 * (1 - i / set.length) +
      0.1 * unitHash(seed, entry.question.id) -
      (repeatAnchor ? 0.2 : 0) -
      0.6 * overlap;
    return { entry, normInfo, score };
  });
  scored.sort((x, y) => y.score - x.score);
  return scored[0];
}

/** Templated resume hook for a bank question (deterministic fallback). */
export function resumeHook(matched: string[], cp: CandidateProfile): string | null {
  for (const t of matched) {
    const evs = cp.evidence.get(t) ?? [];
    const skill = evs.find((e) => e.source === "skill" || e.source === "experience" || e.source === "project");
    if (skill?.source === "skill") return `You listed ${skill.label} on your resume.`;
    if (skill?.context && skill.source === "project") return `Your ${skill.context} project used ${skill.label}.`;
    if (skill?.context && skill.source === "experience") return `You worked with ${skill.label} at ${skill.context}.`;
  }
  return null;
}
