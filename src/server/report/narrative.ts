import "server-only";
import { z } from "zod";
import { chatJSON, llmEnabled } from "@/server/llm";
import type { InterviewMode, InterviewReport, TranscriptRole } from "@/lib/types";
import type { TranscriptTurnRow } from "@/server/db/schema";
import { joinAnd, modeLabel, topicInSentence } from "@/components/report/format";
import { cleanProse } from "@/components/report/present";
import { complexityMatches, type ComputedReport, type ItemFacts } from "./scoring";
import { practiceFallback, practiceFacts, practiceSample } from "./practice-narrative";

/**
 * Coach-style prose around the computed numbers: narrative, strengths, weaknesses, recommendations and
 * transcript highlights. The LLM writes it when available (time-boxed); a deterministic template is the
 * fallback and also fills any gaps. Numbers in LLM prose are checked against the computed facts.
 */

export type Narrative = Pick<
  InterviewReport,
  "narrative" | "strengths" | "weaknesses" | "recommendations" | "highlights"
>;

export interface NarrativeContext {
  mode: InterviewMode;
  targetRole: string;
  /** role preset label ("Backend Engineer") — what the copy says */
  roleLabel: string;
  /** the account's first name — the only name the report may use */
  candidateName: string | null;
  /** other names seen in the session (the resume's) — replaced with candidateName */
  otherNames: string[];
  computed: ComputedReport;
  turns: TranscriptTurnRow[];
}

const LLM_TIMEOUT_MS = 25_000;

// ───────────────────────────── transcript excerpts ─────────────────────────────

interface Excerpt {
  ref: string;
  turn: TranscriptTurnRow;
  itemTitle: string | null;
  askedBefore: string | null;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return (lastStop > max * 0.5 ? cut.slice(0, lastStop + 1) : cut.replace(/\s+\S*$/, "")) + (lastStop > max * 0.5 ? "" : "…");
}

function selectExcerpts(ctx: NarrativeContext, limit = 14): Excerpt[] {
  // candidate turns as cleaned by the scoring pass (analysis of unfinished code removed)
  const cleaned = new Map(ctx.computed.facts.flatMap((f) => f.candidateTurns).map((t) => [t.id, t] as const));
  const sampled = ctx.mode === "practice" ? new Set(practiceSample(ctx.computed).map((f) => f.row.id)) : null;
  const ordered = [...ctx.turns]
    .map((t) => cleaned.get(t.id) ?? t)
    .filter((t) => !sampled || !t.itemId || sampled.has(t.itemId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const titleOf = new Map(ctx.computed.facts.map((f) => [f.row.id, f.title] as const));
  const candidates = ordered
    .map((turn, i) => ({ turn, i }))
    .filter(({ turn }) => turn.role === "candidate" && turn.text.trim().split(/\s+/).length >= 6);
  // Most informative first: analyzed + longer; then keep chronological order.
  const scored = candidates
    .map(({ turn, i }) => {
      const a = turn.analysis;
      const analyzed = a ? 1 : 0;
      const extremity = a?.consistency != null ? Math.abs(a.consistency - 0.5) : 0;
      return { turn, i, rank: analyzed * 2 + extremity + Math.min(1, turn.text.length / 400) };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .sort((a, b) => a.i - b.i);
  return scored.map(({ turn, i }, k) => {
    let askedBefore: string | null = null;
    for (let j = i - 1; j >= 0; j--) {
      if (ordered[j].role === "interviewer") {
        askedBefore = ordered[j].text;
        break;
      }
    }
    return {
      ref: `C${k + 1}`,
      turn,
      itemTitle: turn.itemId ? (titleOf.get(turn.itemId) ?? null) : null,
      askedBefore,
    };
  });
}

// ───────────────────────────── number guard ─────────────────────────────

function collectNumbers(value: unknown, out: Set<number>) {
  if (typeof value === "number" && Number.isFinite(value)) {
    out.add(Math.round(value * 10) / 10);
    out.add(Math.round(value));
    return;
  }
  if (typeof value === "string") {
    for (const m of value.matchAll(/\d+(?:\.\d+)?/g)) out.add(Number(m[0]));
    return;
  }
  if (Array.isArray(value)) value.forEach((v) => collectNumbers(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => collectNumbers(v, out));
}

/** True when every number in `text` (> 10) appears in the facts (±1 for rounding). */
function numbersAreGrounded(text: string, allowed: Set<number>): boolean {
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) {
    const n = Number(m[0]);
    if (n <= 10) continue;
    let ok = false;
    for (const a of allowed) {
      if (Math.abs(a - n) <= 1) {
        ok = true;
        break;
      }
    }
    if (!ok) return false;
  }
  return true;
}

function groundSentences(text: string, allowed: Set<number>): string {
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [text];
  return sentences
    .filter((s) => numbersAreGrounded(s, allowed))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

// ───────────────────────────── LLM ─────────────────────────────

const NarrativeSchema = z.object({
  narrative: z.string(),
  strengths: z.array(z.string()),
  weaknesses: z.array(z.string()),
  recommendations: z.array(z.string()),
  highlights: z.array(z.object({ ref: z.string(), quote: z.string(), note: z.string() })),
});
type NarrativeLlm = z.infer<typeof NarrativeSchema>;

const READINESS_TEXT: Record<ComputedReport["readiness"], string> = {
  ready: "interview-ready",
  almost: "close to interview-ready",
  developing: "developing",
  not_yet: "not yet interview-ready",
};

function practiceResult(f: ItemFacts): string {
  if (f.notReached) return "still open when they finished (not counted)";
  if (!f.row.evaluation) return "skipped";
  if (f.solved) return (f.row.assist?.hints.length ?? 0) > 0 ? "solved with hints" : "solved on their own";
  if (f.row.assist?.solution || f.row.assist?.keyPoints) return "answered only after viewing the solution (not solved)";
  return "not solved yet";
}

function itemFacts(ctx: NarrativeContext, facts: ItemFacts[]) {
  return facts.map((f) => {
    const ev = f.row.evaluation;
    const it = ctx.computed.items.find((x) => x.itemId === f.row.id);
    return {
      q: f.row.seq,
      kind: f.row.kind,
      title: f.title,
      difficulty: f.row.difficulty,
      score: it?.score ?? Math.round(f.score * 100),
      status: f.notReached ? "not reached (not scored)" : f.row.status,
      summary: it?.summary ?? "",
      // the final submission is the ground truth; notes below were taken while they worked
      finalCode:
        ev?.kind === "coding"
          ? {
              testsPassed: ev.run.passed,
              testsTotal: ev.run.total,
              verdict:
                ev.run.passed === ev.run.total && ev.run.total > 0
                  ? "passed every test"
                  : ev.run.passed === 0
                    ? "passed no tests"
                    : "passed some tests",
            }
          : undefined,
      interviewerNotes: f.notes.slice(0, 3),
      claimedComplexity: f.claimedComplexity ?? null,
      ...(ctx.mode === "practice"
        ? {
            hintsUsed: f.row.assist?.hints.length ?? 0,
            solutionShown: Boolean(f.row.assist?.solution || f.row.assist?.keyPoints),
            result: practiceResult(f),
          }
        : {}),
    };
  });
}

function factsFor(ctx: NarrativeContext) {
  const c = ctx.computed;
  const practice = ctx.mode === "practice";
  return {
    candidate: { firstName: ctx.candidateName },
    session: {
      mode: modeLabel(ctx.mode),
      role: ctx.roleLabel,
      durationMin: Math.round(c.durationSec / 60),
      ...(practice ? {} : { overall: c.overall, readiness: READINESS_TEXT[c.readiness] }),
    },
    ...(practice && c.practice ? { practice: practiceFacts(c.practice) } : {}),
    understanding: {
      score: c.understanding.score,
      code: c.understanding.components.code,
      explanation: c.understanding.components.explanation,
      voice: c.understanding.components.voice,
      pattern: c.understanding.pattern,
      summary: c.understanding.explanation,
    },
    dimensions: c.dimensions.map((d) => ({ name: d.label, score: d.score, detail: d.detail })),
    items: itemFacts(ctx, practice ? practiceSample(c) : c.facts),
    topics: c.topics.slice(0, 10),
    voice: {
      spokenAnswers: c.voice.samples,
      wordsPerMinute: c.voice.avgWpm,
      fillersPerMinute: c.voice.fillerPerMin,
      confidence: c.voice.avgConfidence,
      hesitation: c.voice.avgHesitation,
    },
  };
}

const SHARED_RULES = `Hard rules:
- Every number you mention must be copied from FACTS. Never invent, estimate or recompute numbers. Prefer few numbers.
- Refer to questions by their title. Ground every claim in FACTS or the EXCERPTS.
- finalCode (tests passed) is the ground truth about submitted code. interviewerNotes were written WHILE the candidate was still working and may describe unfinished code — never contradict finalCode (e.g. never call code that passed tests empty, a stub or broken).
- Never claim a time complexity or code quality for code that passed no tests.
- Address the candidate as "you". If you use a name, use only candidate.firstName from FACTS, at most once — never any other name, even if one appears in the excerpts.
- Do not comment on proctoring or integrity.
- Write for the candidate in plain language. Never mention internal mechanics or jargon: no "static analysis", "consistency score", "rubric", "depth score", "θ"/ability estimate, "measured empirically", test harness/sandbox, AI models or vendors.`;

const OUTPUT_SPEC = `Output JSON with:
- narrative: 3-5 sentences, a coach-style summary of the session.
- strengths: 3-5 short, specific bullet sentences.
- weaknesses: 3-5 short, specific bullet sentences (areas to improve, phrased constructively).
- recommendations: 4-6 concrete practice actions (imperative, specific: what to practice and how).
- highlights: 3-5 moments from EXCERPTS. "ref" is the excerpt id (e.g. "C3"), "quote" is an exact contiguous substring of that excerpt's candidate text (8-40 words), "note" is one sentence on why the moment matters (good or needs work).`;

const SYSTEM = `You are ProctorMind's interview coach. You write the prose for a candidate's post-interview report.
Voice: second person ("you"), warm but honest, specific, encouraging, no hype, no emoji, no markdown headings.
The product's key idea: it measures whether the candidate understands what they submitted (code vs explanation), not just output correctness. Reflect the understanding pattern.
${SHARED_RULES}
${OUTPUT_SPEC}`;

const PRACTICE_SYSTEM = `You are ProctorMind's practice coach. You write the prose for the summary of an untimed practice session.
Voice: a supportive coach talking to the learner — second person, warm, specific, encouraging, no hype, no emoji, no markdown headings.
This was practice, not an exam: there is no pass/fail and no "interview-ready" verdict — never mention readiness or an overall score. Talk about what they solved, which topics are going well, which need more reps, how they used hints / solutions (hints are fine — encourage trying a little longer first), and what to practise next. The FACTS list a sample of the questions (the weakest and the most recent); practice.* holds the totals.
Each question has a "result": only "solved on their own" / "solved with hints" are wins. A question answered after viewing the solution is NOT a win, whatever its tests say — suggest retrying it without help. Count hints and solutions only from practice.hintsUsed / practice.solutionsViewed.
Recommendations should point at practice.level (the suggested difficulty) and the weakest topics.
${SHARED_RULES}
${OUTPUT_SPEC}`;

function describeTurn(a: TranscriptTurnRow["analysis"]): string | null {
  if (!a) return null;
  const parts: string[] = [];
  if (a.consistency != null) {
    parts.push(
      a.consistency >= 0.7
        ? "explanation matched the code"
        : a.consistency < 0.4
          ? "explanation didn't match the code at that moment"
          : "explanation partly matched the code",
    );
  }
  if (a.depth != null) parts.push(a.depth >= 0.7 ? "technically strong" : a.depth < 0.4 ? "shallow" : "some depth");
  if (a.notes) parts.push(`note: ${clip(a.notes, 160)}`);
  return parts.length ? parts.join("; ") : null;
}

async function llmNarrative(ctx: NarrativeContext, excerpts: Excerpt[]): Promise<NarrativeLlm> {
  const facts = factsFor(ctx);
  const names = (t: string) => cleanProse(t, { firstName: ctx.candidateName, otherNames: ctx.otherNames });
  const excerptBlock = excerpts
    .map((e) => {
      const meta = [e.itemTitle ? `question: ${e.itemTitle}` : null, describeTurn(e.turn.analysis)].filter(Boolean).join("; ");
      return [
        `[${e.ref}]${meta ? ` (${meta})` : ""}`,
        e.askedBefore ? `  Interviewer: ${names(clip(e.askedBefore, 200))}` : null,
        `  Candidate: ${clip(e.turn.text, 450)}`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");
  const prompt = `FACTS (computed, authoritative):\n${JSON.stringify(facts, null, 1)}\n\nEXCERPTS (candidate's own words):\n${excerptBlock || "(no spoken answers were captured)"}\n\nWrite the report prose as JSON.`;
  return chatJSON({
    system: ctx.mode === "practice" ? PRACTICE_SYSTEM : SYSTEM,
    prompt,
    schema: NarrativeSchema,
    name: "report_narrative",
    effort: "medium",
    temperature: 0.4,
    maxTokens: 3500,
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });
}

function normalizeWs(s: string) {
  return s.replace(/[\s’‘'"“”]+/g, " ").trim().toLowerCase();
}

function resolveHighlights(raw: NarrativeLlm["highlights"], excerpts: Excerpt[]): Narrative["highlights"] {
  const byRef = new Map(excerpts.map((e) => [e.ref.toUpperCase(), e] as const));
  const out: Narrative["highlights"] = [];
  const used = new Set<string>();
  for (const h of raw) {
    const ex = byRef.get(h.ref.trim().toUpperCase().replace(/[\[\]]/g, ""));
    if (!ex || used.has(ex.ref)) continue;
    const full = ex.turn.text.replace(/\s+/g, " ").trim();
    const quote = h.quote.replace(/\s+/g, " ").trim().replace(/^["“]|["”]$/g, "");
    let text: string;
    if (quote.length >= 12 && normalizeWs(full).includes(normalizeWs(quote))) {
      const idx = full.toLowerCase().indexOf(quote.toLowerCase());
      text = idx >= 0 ? full.slice(idx, idx + quote.length) : quote;
    } else {
      text = clip(full, 240);
    }
    const note = h.note.trim();
    if (!note) continue;
    used.add(ex.ref);
    out.push({ role: ex.turn.role as TranscriptRole, text, note });
    if (out.length >= 5) break;
  }
  return out;
}

// ───────────────────────────── deterministic fallback ─────────────────────────────

const READINESS_PHRASE: Record<ComputedReport["readiness"], string> = {
  ready: "you're performing at an interview-ready level",
  almost: "you're close to interview-ready",
  developing: "your skills are developing and the gaps are specific and fixable",
  not_yet: "there's a clear foundation to build before the real thing",
};

type DimKey = ComputedReport["dimensions"][number]["key"];
type MeasuredDim = ComputedReport["dimensions"][number] & { score: number };

/** Dimension names for use mid-sentence. */
const DIM_IN_SENTENCE: Record<DimKey, string> = {
  understanding: "understanding",
  correctness: "correctness",
  efficiency: "efficiency",
  code_quality: "code quality",
  communication: "communication",
  confidence: "confidence",
  aptitude: "aptitude",
  fundamentals: "CS fundamentals",
};

const STRENGTH_LEAD: Record<DimKey, string> = {
  understanding: "Your explanations backed up your answers",
  correctness: "Your code was largely correct",
  efficiency: "Your solutions ran at or near optimal complexity",
  code_quality: "Your code was clean and readable",
  communication: "You explained yourself clearly",
  confidence: "You sounded composed and sure of your answers",
  aptitude: "Strong aptitude",
  fundamentals: "Solid CS fundamentals",
};

const WEAKNESS_LEAD: Record<DimKey, string> = {
  understanding: "Your explanations didn't always back up your answers",
  correctness: "Correctness needs work",
  efficiency: "Solutions weren't yet optimal",
  code_quality: "Code quality has room to improve",
  communication: "Your explanations were hard to follow at times",
  confidence: "You sounded hesitant",
  aptitude: "Aptitude questions were a struggle",
  fundamentals: "CS fundamentals have gaps",
};

function lcFirst(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function dimSentence(lead: string, d: MeasuredDim): string {
  if (d.key === "understanding") return `${lead}.`;
  return `${lead} — ${lcFirst(d.detail)}`;
}

function measured(ctx: NarrativeContext): MeasuredDim[] {
  return ctx.computed.dimensions.filter((d): d is MeasuredDim => d.score != null);
}

function codingMisses(facts: ItemFacts[]) {
  return facts.filter(
    (f) =>
      f.coding &&
      f.coding.run.passed > 0 &&
      f.coding.complexity &&
      f.coding.complexity.estimated !== "unknown" &&
      f.coding.optimalComplexity &&
      !complexityMatches(f.coding.complexity.estimated, f.coding.optimalComplexity),
  );
}

export function fallbackNarrative(ctx: NarrativeContext): Narrative {
  const c = ctx.computed;
  const dims = measured(ctx);
  const mode = modeLabel(ctx.mode);
  const scoredItems = c.facts.filter((f) => f.scored);

  if (scoredItems.length === 0) {
    const untimed = ctx.mode === "practice";
    const session = untimed ? "practice session" : mode;
    return {
      narrative: `This ${session} ended before any question was answered, so there isn't enough evidence for a meaningful score yet. Start another session when you have a quiet stretch of time, answer at least a few questions and talk through your thinking out loud — this report will then fill in with specific feedback.`,
      strengths: ["You set up a session and got started — the hardest step for most people."],
      weaknesses: ["No questions were answered, so no skills could be measured."],
      recommendations: [
        `Start a new ${session} and aim to finish at least three questions.`,
        "Think out loud from the first minute — the interviewer scores your explanations, not just your answers.",
        "Check your microphone in the lobby so your spoken answers are captured.",
        untimed
          ? "Stuck on the first one? Take a hint early — it's there to keep you moving."
          : "Block out the full session length so you can finish without interruptions.",
      ],
      highlights: [],
    };
  }

  if (ctx.mode === "practice" && c.practice) {
    return { ...practiceFallback(ctx, c.practice), highlights: fallbackHighlights(ctx) };
  }

  const byScore = [...dims].sort((a, b) => b.score - a.score);
  const best = byScore[0];
  const worst = byScore[byScore.length - 1];
  const weakTopics = [...c.topics].filter((t) => t.accuracy < 60).sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts);
  const strongTopics = [...c.topics].filter((t) => t.accuracy >= 80).sort((a, b) => b.accuracy - a.accuracy || b.attempts - a.attempts);
  const misses = codingMisses(c.facts);
  const u = c.understanding;
  const weakTopicText = joinAnd(weakTopics.slice(0, 2).map((t) => topicInSentence(t.topic)));

  // narrative
  const sentences: string[] = [];
  sentences.push(
    `You finished the ${mode} for the ${ctx.roleLabel} role with an overall score of ${c.overall}, which means ${READINESS_PHRASE[c.readiness]}.`,
  );
  if (best && best.score >= 60) {
    sentences.push(`Your strongest area was ${DIM_IN_SENTENCE[best.key]}, at ${best.score}.`);
  }
  switch (u.pattern) {
    case "correct_but_unexplained":
      sentences.push(
        "Your code worked more often than you could explain why — that gap is exactly what a real interviewer probes, so practice narrating your approach as you write it.",
      );
      break;
    case "explained_but_code_short":
      sentences.push(
        "You reasoned clearly about the problems but the implementation didn't keep up — the ideas are there, so the work now is turning them into passing code.",
      );
      break;
    case "consistent_strong":
      sentences.push("What you said matched what your code did, which is the strongest signal that you genuinely understand your solutions.");
      break;
    case "code_only":
      sentences.push("You said little while coding, so the report couldn't verify how well you understand your own solutions — thinking out loud will change that.");
      break;
    case "mixed":
    case "both_developing":
      if (u.unexplainedItems.length) {
        sentences.push(
          `On ${joinAnd(u.unexplainedItems.slice(0, 2))} your code mostly worked, but what you described didn't match what you submitted — make sure your explanation is of the code you actually wrote.`,
        );
      } else if (u.pattern === "both_developing") {
        sentences.push("Both the code and your explanations have room to grow, so slow down and make each step deliberate.");
      }
      break;
    default:
      break;
  }
  if (worst && best && worst.key !== best.key && worst.score < 70) {
    sentences.push(`The biggest opportunity is ${DIM_IN_SENTENCE[worst.key]}, at ${worst.score}.`);
  }
  sentences.push(
    weakTopics.length
      ? `Put your next few practice hours into ${weakTopicText}, then run another session to see the difference.`
      : "Keep the momentum going with another session at a slightly harder level.",
  );

  // strengths
  const strengths: string[] = [];
  for (const d of byScore.filter((d) => d.score >= 70).slice(0, 3)) strengths.push(dimSentence(STRENGTH_LEAD[d.key], d));
  if (u.pattern === "consistent_strong" && !strengths.some((s) => s.startsWith(STRENGTH_LEAD.understanding))) {
    strengths.push("Your explanations matched what your code actually did.");
  }
  const strongItems = scoredItems.filter((f) => f.score >= 0.8 && f.row.kind !== "mcq").slice(0, 2);
  for (const f of strongItems) strengths.push(`Strong work on “${f.title}”.`);
  if (strongTopics.length) {
    strengths.push(`Accurate on ${joinAnd(strongTopics.slice(0, 3).map((t) => topicInSentence(t.topic)))}.`);
  }
  if (c.voice.avgWpm != null && c.voice.avgWpm >= 110 && c.voice.avgWpm <= 170) {
    strengths.push(`A comfortable speaking pace of ${c.voice.avgWpm} words per minute.`);
  }
  if (strengths.length < 3) strengths.push("You stayed with the session to the end and kept engaging with the interviewer.");
  if (strengths.length < 3) strengths.push("Every answer you gave is now evidence you can build on in the next session.");

  // weaknesses
  const weaknesses: string[] = [];
  const weakDims = [...byScore].reverse().filter((d) => d.score < 60);
  const specificUnderstanding = u.unexplainedItems.length > 0 || u.underdeliveredItems.length > 0;
  for (const d of weakDims.filter((d) => !(d.key === "understanding" && specificUnderstanding)).slice(0, 3)) {
    weaknesses.push(dimSentence(WEAKNESS_LEAD[d.key], d));
  }
  if (u.unexplainedItems.length) {
    weaknesses.push(`Your explanation didn't match your working code on ${joinAnd(u.unexplainedItems.slice(0, 2))}.`);
  }
  if (u.underdeliveredItems.length) {
    weaknesses.push(`Good reasoning on ${joinAnd(u.underdeliveredItems.slice(0, 2))} didn't make it into passing code.`);
  }
  if (!weakDims.some((d) => d.key === "efficiency")) {
    for (const f of misses.slice(0, 2)) {
      weaknesses.push(`“${f.title}” ran at ${f.coding!.complexity!.estimated}, but ${f.coding!.optimalComplexity} is achievable.`);
    }
  }
  if (c.voice.fillerPerMin != null && c.voice.fillerPerMin > 5) {
    weaknesses.push(`Filler words came up often (${c.voice.fillerPerMin} per minute).`);
  }
  if (weakTopics.length) {
    weaknesses.push(`Lower accuracy on ${joinAnd(weakTopics.slice(0, 3).map((t) => topicInSentence(t.topic)))}.`);
  }
  if (weaknesses.length < 3 && u.pattern === "code_only") weaknesses.push("Little spoken explanation while coding.");
  if (weaknesses.length < 3) weaknesses.push("This session didn't find your ceiling — push for harder questions next time.");
  if (weaknesses.length < 3) weaknesses.push("State time and space complexity out loud before you're asked.");

  // recommendations
  const recs: string[] = [];
  if (weakTopics.length) {
    recs.push(
      `Spend a focused session on ${weakTopicText}: work through three or four questions and explain each answer out loud before checking it.`,
    );
  }
  if (misses.length) {
    recs.push(
      "Before coding, state the brute-force complexity, then ask which data structure (hash map, heap, two pointers, sorting) removes the bottleneck.",
    );
  }
  if (u.pattern === "correct_but_unexplained" || u.pattern === "code_only" || u.unexplainedItems.length) {
    recs.push("Practice narrating: after each function you write, say in one sentence what it does, why it's correct and its complexity.");
  }
  if (u.pattern === "explained_but_code_short" || u.underdeliveredItems.length) {
    recs.push("Turn explanations into code faster: write the plan as comments first, then fill in one comment at a time and run the sample tests early.");
  }
  const weakKeys = new Set(weakDims.map((d) => d.key));
  if (weakKeys.has("aptitude")) recs.push("Do a timed set of ten quantitative and logical questions daily, and review every miss.");
  if (weakKeys.has("fundamentals")) recs.push("Review core CS topics (DBMS, OS, networks) with flashcards, then explain each concept aloud in under a minute.");
  if (weakKeys.has("code_quality")) recs.push("Refactor one of your solutions: clear names, small helper functions and no more than two levels of nesting.");
  if (weakKeys.has("correctness")) recs.push("Before submitting, test your code against edge cases you write yourself: empty input, one element, duplicates and the largest size.");
  if (weakKeys.has("communication") || (c.voice.fillerPerMin ?? 0) > 5) {
    recs.push("Record yourself explaining a solution for two minutes; replace every filler word with a short, deliberate pause.");
  }
  if (weakKeys.has("confidence")) recs.push("Open each answer with your conclusion, then give the reasoning — it sounds more assured and is easier to follow.");
  if (recs.length < 3) recs.push("Re-solve today's missed questions without notes, then compare your approach with the optimal one.");
  if (recs.length < 3) recs.push("For every solution, name one alternative approach and explain the trade-off out loud.");
  recs.push(`Take another ${mode} in a few days to measure your progress against this report.`);

  return {
    narrative: sentences.slice(0, 5).join(" "),
    strengths: dedupe(strengths).slice(0, 5),
    weaknesses: dedupe(weaknesses).slice(0, 5),
    recommendations: dedupe(recs).slice(0, 6),
    highlights: fallbackHighlights(ctx),
  };
}

function fallbackHighlights(ctx: NarrativeContext): Narrative["highlights"] {
  const excerpts = selectExcerpts(ctx, 40);
  const highlights: Narrative["highlights"] = [];
  const analyzed = excerpts.filter((e) => e.turn.analysis);
  const bestTurn = [...analyzed].sort((a, b) => quality(b) - quality(a))[0];
  const worstTurn = [...analyzed]
    .filter((e) => (e.turn.analysis?.consistency ?? 1) < 0.5)
    .sort((a, b) => (a.turn.analysis?.consistency ?? 1) - (b.turn.analysis?.consistency ?? 1))[0];
  const claimTurn = analyzed.find((e) => e.turn.analysis?.claimedComplexity);
  const pushHighlight = (e: Excerpt | undefined, fallbackNote: string) => {
    if (!e || highlights.some((h) => h.text === clip(e.turn.text, 240))) return;
    highlights.push({
      role: e.turn.role as TranscriptRole,
      text: clip(e.turn.text, 240),
      note: e.turn.analysis?.notes?.trim() ? clip(e.turn.analysis.notes, 200) : fallbackNote,
    });
  };
  pushHighlight(bestTurn, "One of your clearest explanations of the session.");
  pushHighlight(worstTurn, "Here your explanation drifted from what the code actually did.");
  pushHighlight(claimTurn, "You stated the complexity of your approach — exactly the habit interviewers look for.");
  for (const e of excerpts) {
    if (highlights.length >= 3) break;
    pushHighlight(e, e.itemTitle ? `Your reasoning on “${e.itemTitle}”.` : "A representative moment from your session.");
  }
  return highlights.slice(0, 5);
}

function quality(e: Excerpt): number {
  const a = e.turn.analysis;
  if (!a) return 0;
  return (a.consistency ?? 0.5) + (a.depth ?? 0.5) + (a.clarity ?? 0.5) * 0.5;
}

export function dedupe(xs: string[]): string[] {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = x.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function cleanList(xs: string[], allowed: Set<number>, max: number): string[] {
  return dedupe(
    xs
      .map((x) => x.replace(/^\s*[-*•\d.)]+\s*/, "").trim())
      .filter((x) => x.length > 3 && numbersAreGrounded(x, allowed)),
  ).slice(0, max);
}

function fill(primary: string[], backup: string[], min: number, max: number): string[] {
  const out = [...primary];
  for (const b of backup) {
    if (out.length >= min) break;
    if (!out.some((o) => o.toLowerCase() === b.toLowerCase())) out.push(b);
  }
  return out.slice(0, max);
}

// ───────────────────────────── entry point ─────────────────────────────

export async function writeNarrative(
  ctx: NarrativeContext,
  opts: { useLlm?: boolean } = {},
): Promise<Narrative & { source: "llm" | "template" }> {
  const prose = await draftNarrative(ctx, opts);
  // names + plain language, whichever path wrote it
  const clean = (t: string) => cleanProse(t, { firstName: ctx.candidateName, otherNames: ctx.otherNames });
  const list = (xs: string[]) => xs.map(clean).filter((x) => x.length > 3);
  return {
    ...prose,
    narrative: clean(prose.narrative),
    strengths: list(prose.strengths),
    weaknesses: list(prose.weaknesses),
    recommendations: list(prose.recommendations),
    highlights: prose.highlights.map((h) => ({ ...h, note: clean(h.note) || "A clear moment from your explanation." })),
  };
}

async function draftNarrative(
  ctx: NarrativeContext,
  opts: { useLlm?: boolean },
): Promise<Narrative & { source: "llm" | "template" }> {
  const fallback = fallbackNarrative(ctx);
  const hasEvidence = ctx.computed.facts.some((f) => f.scored);
  if (opts.useLlm === false || !llmEnabled() || !hasEvidence) return { ...fallback, source: "template" };

  const excerpts = selectExcerpts(ctx);
  let raw: NarrativeLlm;
  try {
    raw = await llmNarrative(ctx, excerpts);
  } catch (err) {
    console.warn("[report] narrative LLM failed, using template:", err instanceof Error ? err.message : err);
    return { ...fallback, source: "template" };
  }

  const allowed = new Set<number>();
  collectNumbers(factsFor(ctx), allowed);
  const narrative = groundSentences(raw.narrative, allowed);
  const sentenceCount = (narrative.match(/[.!?](\s|$)/g) ?? []).length;
  const highlights = resolveHighlights(raw.highlights, excerpts);
  return {
    narrative: sentenceCount >= 2 ? narrative : fallback.narrative,
    strengths: fill(cleanList(raw.strengths, allowed, 5), fallback.strengths, 3, 5),
    weaknesses: fill(cleanList(raw.weaknesses, allowed, 5), fallback.weaknesses, 3, 5),
    recommendations: fill(cleanList(raw.recommendations, allowed, 6), fallback.recommendations, 4, 6),
    highlights: highlights.length >= Math.min(3, fallback.highlights.length)
      ? highlights
      : fill2(highlights, fallback.highlights),
    source: "llm",
  };
}

function fill2(primary: Narrative["highlights"], backup: Narrative["highlights"]): Narrative["highlights"] {
  const out = [...primary];
  for (const b of backup) {
    if (out.length >= 3) break;
    if (!out.some((o) => o.text === b.text)) out.push(b);
  }
  return out.slice(0, 5);
}

