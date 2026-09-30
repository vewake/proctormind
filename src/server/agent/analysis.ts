import "server-only";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { chatJSON, llmEnabled } from "@/server/llm";
import type { ComplexityClass, Language, TurnAnalysis, VoiceMetrics } from "@/lib/types";
import {
  analyzeCode,
  complexityRank,
  extractComplexityClaim,
  isUntouchedStarter,
  normalizeComplexity,
  plainText,
  truncate,
  type CodeFacts,
} from "./code-facts";

/**
 * Per-candidate-turn analysis (runs after the reply, via `after()`): does the explanation match the code,
 * how deep/accurate and how clear is it, which complexity did they claim. Stored in transcript_turns.analysis
 * and aggregated by the report ("genuine understanding").
 */

export interface AnalysisInput {
  turnId: string;
  utterance: string;
  voice: VoiceMetrics | null;
  itemKind: "coding" | "mcq" | "conceptual" | null;
  itemTitle: string | null;
  itemSummary: string | null;
  /** the interviewer line they were answering */
  question: string | null;
  code: { language: Language; code: string } | null;
  /** starter template for the code's language — explanations given before real code are plans */
  starter?: string | null;
  optimal: { time: string; space: string; approach: string } | null;
  measuredComplexity: string | null;
  /** the interview's role track — depth is judged against what that role cares about */
  role?: { label: string; emphasis: string } | null;
}

const llmSchema = z.object({
  consistency: z.number().nullable(),
  depth: z.number().nullable(),
  clarity: z.number().nullable(),
  claimedComplexity: z.string().nullable(),
  notes: z.string(),
});

const SYSTEM = `You assess ONE spoken answer from a candidate in a live technical interview (it's a speech transcript, so ignore disfluencies and transcription typos). Return JSON with:
- consistency: 0..1 — does what they SAID match what their CODE actually does (approach, data structures, complexity)? null if there is no code, or the utterance doesn't describe the code.
- depth: 0..1 — technical depth and accuracy (0.2 vague or wrong, 0.5 reasonable but shallow, 0.8+ precise, correct, considers trade-offs/edge cases). null if it's just a short acknowledgement.
- clarity: 0..1 — how clearly and logically they communicated. null for a short acknowledgement.
- claimedComplexity: the TIME complexity they stated, normalized like "O(n log n)", or null if they didn't state one.
- notes: one sentence (max 25 words), third person, specific — e.g. "Claims O(n) but the code has a nested loop over the array."`;

export async function analyzeCandidateTurn(raw: AnalysisInput): Promise<TurnAnalysis> {
  // Before real code exists the candidate is describing a plan: there is nothing to be consistent with
  // yet. Plans are reconciled against the submitted code later (reconcilePlanTurns).
  const planning = raw.itemKind === "coding" && (!raw.code || isUntouchedStarter(raw.code.code, raw.starter));
  const input: AnalysisInput = planning ? { ...raw, code: null } : raw;
  const heuristic = heuristicAnalysis(input);
  const words = input.utterance.trim().split(/\s+/).filter(Boolean).length;
  if (words <= 3 || !llmEnabled()) return heuristic;
  try {
    const out = await chatJSON({
      system: SYSTEM,
      prompt: analysisPrompt(input),
      schema: llmSchema,
      name: "turn_analysis",
      effort: "low",
      maxTokens: 1500,
      temperature: 0.2,
    });
    const hasCode = Boolean(input.itemKind === "coding" && input.code?.code.trim());
    const claimed = out.claimedComplexity ? normalizeComplexity(out.claimedComplexity) ?? out.claimedComplexity : null;
    return {
      consistency: hasCode ? clamp01(out.consistency) : null,
      depth: clamp01(out.depth),
      clarity: clamp01(out.clarity),
      claimedComplexity: claimed ?? heuristic.claimedComplexity ?? null,
      notes: truncate(out.notes || heuristic.notes, 220),
    };
  } catch (err) {
    console.warn("[agent] turn analysis LLM failed, using heuristic:", err instanceof Error ? err.message : err);
    return heuristic;
  }
}

export async function analyzeAndStore(input: AnalysisInput): Promise<void> {
  const exists = () =>
    db.select({ analysis: schema.transcriptTurns.analysis }).from(schema.transcriptTurns).where(eq(schema.transcriptTurns.id, input.turnId)).get();
  if (!exists()) return; // e.g. a speculative turn that was withdrawn
  const analysis = await analyzeCandidateTurn(input);
  const row = exists();
  if (!row) return;
  // reconcilePlanTurns may already have judged this plan against the final code — keep that verdict
  const merged =
    row.analysis?.consistency != null && analysis.consistency == null
      ? { ...analysis, consistency: row.analysis.consistency, notes: row.analysis.notes }
      : analysis;
  db.update(schema.transcriptTurns).set({ analysis: merged }).where(eq(schema.transcriptTurns.id, input.turnId)).run();
}

// ───────────────────────────── plan reconciliation ─────────────────────────────

const reconcileSchema = z.object({
  turns: z.array(z.object({ id: z.string(), consistency: z.number().nullable(), note: z.string() })),
});

const RECONCILE_SYSTEM = `A candidate explained their plan out loud BEFORE writing code, then wrote and submitted a solution. For each plan utterance, judge whether the plan they described matches what their FINAL submitted code actually does (approach, data structures, complexity). Transcripts are speech-to-text, so ignore disfluencies. Return JSON {"turns":[{"id","consistency","note"}]}:
- consistency 0..1: 1 = the code implements exactly the described plan; 0.5 = partly (changed approach midway, or plan too vague to check); 0 = contradicts it. null if the utterance isn't about the solution at all.
- note: one short sentence, third person, e.g. "Planned a hash map with one pass; the final code does exactly that."`;

/**
 * After a coding submit: judge the item's plan-phase utterances (spoken before real code existed, so their
 * consistency is null) against the FINAL submitted code, and write consistency + a note into their analysis.
 * One LLM call (effort low), heuristic fallback. Idempotent; safe to call more than once.
 */
export async function reconcilePlanTurns(interviewId: string, itemId: string): Promise<{ updated: number }> {
  const item = db
    .select()
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.id, itemId))
    .get();
  if (!item || item.interviewId !== interviewId || item.kind !== "coding") return { updated: 0 };
  const final = item.response?.kind === "coding" ? item.response : item.draft?.kind === "coding" ? item.draft : null;
  if (!final?.code.trim()) return { updated: 0 };
  const content = item.content;
  const starter = content.kind === "coding" ? content.starterCode[final.language] : null;
  if (isUntouchedStarter(final.code, starter)) return { updated: 0 };

  const turns = db
    .select()
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, interviewId))
    .all()
    .filter((t) => t.itemId === itemId && t.role === "candidate")
    .filter((t) => t.text.trim().split(/\s+/).length >= 5)
    .filter((t) => !item.submittedAt || t.createdAt <= item.submittedAt)
    // plan-phase = no consistency verdict yet (no real code existed when they said it)
    .filter((t) => t.analysis == null || t.analysis.consistency == null)
    .slice(-8);
  if (!turns.length) return { updated: 0 };

  const ev = item.evaluation?.kind === "coding" ? item.evaluation : null;
  const measured = ev?.complexity?.estimated && ev.complexity.estimated !== "unknown" ? ev.complexity.estimated : null;
  const verdicts = new Map<string, { consistency: number | null; note: string }>();

  if (llmEnabled()) {
    try {
      const code = final.code.split("\n").slice(0, 120).join("\n");
      const prompt = [
        `Problem: ${content.title}${content.kind === "coding" ? ` — ${truncate(plainText(content.statement), 300)}` : ""}`,
        ev ? `Result: ${ev.run.passed}/${ev.run.total} tests passed${measured ? `, measured complexity about ${measured}` : ""}.` : "",
        `Final submitted code (${final.language}):\n${code}`,
        `Plan utterances:\n${turns.map((t) => `- id=${t.id}: "${truncate(t.text, 500)}"`).join("\n")}`,
      ]
        .filter(Boolean)
        .join("\n\n");
      const out = await chatJSON({ system: RECONCILE_SYSTEM, prompt, schema: reconcileSchema, name: "plan_reconciliation", effort: "low", maxTokens: 2000, temperature: 0.2 });
      for (const v of out.turns) verdicts.set(v.id, { consistency: clamp01(v.consistency), note: truncate(v.note, 160) });
    } catch (err) {
      console.warn("[agent] plan reconciliation LLM failed, using heuristic:", err instanceof Error ? err.message : err);
    }
  }

  const facts = analyzeCode(final.code, final.language);
  let updated = 0;
  for (const t of turns) {
    let v = verdicts.get(t.id);
    if (!v) {
      const text = t.text.toLowerCase();
      const claim = extractComplexityClaim(t.text);
      const terms = TECH_TERMS.filter((k) => text.includes(k)).length;
      if (!claim && terms < 2) continue; // not about the solution
      const h = codeConsistency(text, claim, facts, measured);
      v = { consistency: h.score, note: h.note || "Plan compared heuristically with the final code." };
    }
    if (v.consistency == null) continue;
    const prev = t.analysis;
    const analysis: TurnAnalysis = {
      consistency: v.consistency,
      depth: prev?.depth ?? null,
      clarity: prev?.clarity ?? null,
      claimedComplexity: prev?.claimedComplexity ?? extractComplexityClaim(t.text),
      notes: truncate(`Plan vs final code: ${v.note}`, 220),
    };
    db.update(schema.transcriptTurns).set({ analysis }).where(eq(schema.transcriptTurns.id, t.id)).run();
    updated++;
  }
  return { updated };
}

function analysisPrompt(i: AnalysisInput): string {
  const parts: string[] = [];
  if (i.role) parts.push(`Role track: ${i.role.label} (the interviewer weighs ${i.role.emphasis}).`);
  if (i.itemTitle) parts.push(`Item (${i.itemKind}): ${i.itemTitle}${i.itemSummary ? ` — ${truncate(plainText(i.itemSummary), 400)}` : ""}`);
  if (i.optimal) parts.push(`Reference (for judging accuracy): ${truncate(i.optimal.approach, 200)}; optimal ${i.optimal.time} time, ${i.optimal.space} space.`);
  if (i.measuredComplexity) parts.push(`Measured complexity of their submitted code: ${i.measuredComplexity}.`);
  if (i.code?.code.trim()) {
    const lines = i.code.code.split("\n").slice(0, 80).join("\n");
    parts.push(`Their code (${i.code.language}):\n${lines}`);
  } else if (i.itemKind === "coding") parts.push("Their code: none yet — they are describing their plan (consistency must be null).");
  if (i.question) parts.push(`Interviewer just said: "${truncate(i.question, 300)}"`);
  parts.push(`Candidate said: "${truncate(i.utterance, 1500)}"`);
  return parts.join("\n\n");
}

// ───────────────────────────── heuristic fallback ─────────────────────────────

const TECH_TERMS = [
  "hash", "map", "dictionary", "set", "array", "list", "index", "pointer", "two pointers", "window", "loop",
  "iterate", "recursion", "recursive", "stack", "queue", "heap", "priority", "tree", "graph", "node", "edge",
  "bfs", "dfs", "breadth", "depth", "sort", "binary search", "complexity", "linear", "logarithmic", "quadratic",
  "constant", "space", "memory", "time", "cache", "memo", "dynamic programming", "dp", "greedy", "edge case",
  "empty", "null", "overflow", "duplicate", "negative", "trade-off", "tradeoff", "invariant", "amortized",
  "worst case", "best case", "average", "prefix", "suffix", "interval", "string", "substring", "matrix",
  "database", "index", "query", "latency", "throughput", "scale", "shard", "replica", "consistency", "api",
];

export function heuristicAnalysis(i: AnalysisInput): TurnAnalysis {
  const text = i.utterance.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean);
  const n = words.length;
  const claim = extractComplexityClaim(i.utterance);
  if (n <= 3) {
    return { consistency: null, depth: null, clarity: null, notes: "Short acknowledgement.", claimedComplexity: claim };
  }

  const terms = new Set(TECH_TERMS.filter((t) => text.includes(t)));
  const lengthFactor = n < 8 ? 0.35 : n < 20 ? 0.7 : n <= 160 ? 1 : 0.85;
  const depth = clamp01((0.18 + 0.075 * Math.min(terms.size, 8) + (claim ? 0.12 : 0)) * (0.55 + 0.45 * lengthFactor));

  const v = i.voice;
  const fillerRate = v ? v.fillerCount / Math.max(1, v.wordCount) : (text.match(/\b(um|uh|erm|like|you know)\b/g)?.length ?? 0) / n;
  const clarity = clamp01(
    0.72 - Math.min(0.3, fillerRate * 2.2) - (v ? 0.2 * v.hesitation : 0) + (n >= 12 && n <= 140 ? 0.08 : -0.08),
  );

  let consistency: number | null = null;
  let note = "";
  // only judge consistency when they actually talk about the solution
  if (i.itemKind === "coding" && i.code?.code.trim() && (claim || terms.size >= 2)) {
    const facts = analyzeCode(i.code.code, i.code.language);
    const res = codeConsistency(text, claim, facts, i.measuredComplexity);
    consistency = res.score;
    note = res.note;
  }
  if (!note) {
    if (claim) note = `States ${claim} time complexity.`;
    else if (terms.size >= 4) note = `Explanation touches ${[...terms].slice(0, 3).join(", ")}.`;
    else if (terms.size === 0) note = "Explanation stays high-level without technical specifics.";
    else note = "Gives a partial explanation of the approach.";
  }
  return {
    consistency,
    depth: round2(depth),
    clarity: round2(clarity),
    notes: note,
    claimedComplexity: claim,
  };
}

function codeConsistency(
  text: string,
  claim: ComplexityClass | null,
  f: CodeFacts,
  measured: string | null,
): { score: number; note: string } {
  let score = 0.6;
  let note = "";
  const actual = measured && measured !== "unknown" ? measured : f.staticGuess !== "unknown" ? f.staticGuess : null;
  if (claim && actual) {
    const diff = complexityRank(actual) - complexityRank(claim);
    if (diff === 0) score += 0.25;
    else if (diff > 0) {
      score -= 0.3;
      note = `Claims ${claim} but the code looks like ${actual}${f.loopDepth >= 2 ? " (nested loops)" : ""}.`;
    } else score -= 0.1;
  }
  const says = (re: RegExp) => re.test(text);
  if (says(/\bhash|\bmap\b|dictionary|\bset\b|lookup/)) {
    if (f.usesHash) score += 0.1;
    else {
      score -= 0.2;
      note ||= "Describes a hash-based approach the code doesn't use.";
    }
  }
  if (says(/\bsort/)) score += f.sorts ? 0.08 : -0.15;
  if (says(/recurs/)) score += f.recursive ? 0.08 : -0.1;
  if (says(/binary search/)) score += f.binarySearch ? 0.08 : -0.12;
  if (says(/\bheap\b|priority queue/)) score += f.usesHeap ? 0.08 : -0.12;
  return { score: round2(clamp01(score)) ?? 0.5, note };
}

function clamp01(x: number | null | undefined): number | null {
  if (x == null || !Number.isFinite(x)) return null;
  // tolerate models that answer on a 0..10 or 0..100 scale
  const v = x > 1 && x <= 10 ? x / 10 : x > 10 && x <= 100 ? x / 100 : x;
  return Math.min(1, Math.max(0, v));
}

function round2(x: number | null): number | null {
  return x == null ? null : Math.round(x * 100) / 100;
}
