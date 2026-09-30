import type { CodingEvaluation, InterviewReport } from "@/lib/types";
import { codeQualityScore, codingSummary } from "./format";

/**
 * Plain-language and consistency pass over report prose. Runs when a report is generated (on the LLM's
 * output) and again when a stored report is shown, so reports written by older versions get the same fixes:
 * the candidate is addressed by their account name, internal jargon is rewritten or dropped, and sentences
 * that contradict the measured results (an "empty stub" that passed every test) are removed.
 */

// ───────────────────────────── sentences ─────────────────────────────

/** Split at whitespace after terminal punctuation ("2.5" and "O(n)." stay intact; joining with " " restores it). */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?]["”’)]?)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function capitalize(s: string): string {
  return s.replace(/^(\W*)(\p{Ll})/u, (_, pre: string, c: string) => pre + c.toUpperCase());
}

// ───────────────────────────── jargon ─────────────────────────────

/**
 * Sentences mentioning these are about the machinery, not the candidate — dropped. Only our own jargon, on
 * purpose: "LLM", "a sandboxed environment", "a test harness", "a GLM" or "θ is updated by gradient descent"
 * can be legitimate interview content (ML / security / data roles).
 */
const MACHINERY =
  /(?:θ\s*(?:=|≈|:)\s*[-−+]?\d|\(θ\)|\byour θ|\bIRT\b|item response theory|ability estimate|\bDeepgram\b|\b(?:our|the) (?:hidden[- ])?test harness\b|analyst note|\bsandbox(?:ed)? (?:run|runner)s?\b|\bour sandbox\b)/i;

/** Our explanation-depth metric ("depth score 64", "depth 72/100", "explanation depth 70") — never "recursion depth 10^5". */
const DEPTH = String.raw`(?:(?:explanation depth(?: score)?|depth score):? (?:of )?\d+(?:\/100)?|depth:? (?:of )?\d+\/100)(?![\d^]|\.\d)`;

const REWRITES: [RegExp, string][] = [
  [/\bstatic[- ]analysis (?:score )?averaged\b/gi, "code quality averaged"],
  [/\bstatic[- ]analysis flagged no issues\b/gi, "no code-quality issues came up"],
  [/\bstatic[- ]analysis\b/gi, "code checks"],
  [new RegExp(String.raw`\s*\(${DEPTH}\)`, "gi"), ""],
  [new RegExp(String.raw`\s*[·,;]\s*${DEPTH}`, "gi"), ""],
  [new RegExp(String.raw`\b${DEPTH}`, "gi"), "depth"],
  [/\s*at \d+\/\d+\/\d+,? reweighted over what was measured/gi, ""],
  [/\bconsistency score\b/gi, "how well your explanation matched your code"],
  [/\b(?:average )?rubric scores?\b/gi, "key-point score"],
  [/\brubric\b/gi, "key points"],
  [/\bmeasured empirically\b/gi, "measured"],
  [/\b(\d+) wpm\b/gi, "$1 words per minute"],
  [/\bresume-conditioned\b/gi, "personalised"],
];

export function plainLanguage(text: string): string {
  if (!text) return text;
  const kept = splitSentences(text)
    .filter((s) => !MACHINERY.test(s))
    .map((s) => {
      const out = REWRITES.reduce((acc, [re, to]) => acc.replace(re, to), s).replace(/\s{2,}/g, " ");
      return out === s ? s : capitalize(out);
    });
  return kept.join(" ").trim();
}

// ───────────────────────────── names ─────────────────────────────

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace any other name (e.g. the resume's) with the account first name, or drop a leading "Name, ". */
export function replaceNames(text: string, firstName: string | null, otherNames: string[]): string {
  let out = text;
  const others = [...new Set(otherNames.map((n) => n.trim()).filter((n) => n.length >= 2))]
    .filter((n) => !firstName || n.toLowerCase() !== firstName.toLowerCase())
    .sort((a, b) => b.length - a.length);
  for (const name of others) {
    const re = new RegExp(`\\b${escapeRe(name)}\\b`, "g");
    if (firstName) out = out.replace(re, firstName);
    else out = capitalize(out.replace(new RegExp(`(^|[.!?]\\s+)${escapeRe(name)},\\s*`, "g"), "$1").replace(re, "you"));
  }
  return out;
}

/** Full name + first name of a person, for replaceNames(). */
export function nameVariants(name: string | null | undefined): string[] {
  const full = (name ?? "").trim();
  if (!full) return [];
  const first = full.split(/\s+/)[0];
  return full === first ? [full] : [full, first];
}

// ───────────────────────────── contradictions ─────────────────────────────

const STUB_CLAIM =
  /\b(?:empty stub|stub|stubbed|empty (?:string|function|solution|body|return)|placeholder|starter code|no (?:working |real |actual )?code)\b/i;
const MISMATCH_CLAIM =
  /(?:\b(?:didn'?t|did not|wasn'?t|was not|doesn'?t|does not|never|weren'?t)\s+(?:quite\s+)?(?:match|matched|back|backed|follow(?:ed)? through|reflect)|\bmismatch|\bgap between what you (?:know|said|explained|described))/i;

interface Truth {
  /** coding items whose final code passed at least one test */
  passing: string[];
  /** coding items whose "explanation didn't match" came from notes taken before the code was written */
  stale: string[];
}

function mentions(sentence: string, title: string): boolean {
  const s = sentence.toLowerCase();
  const t = title.toLowerCase().trim();
  if (!t) return false;
  if (s.includes(t)) return true;
  const short = t.split(/\s+/).slice(0, 2).join(" ");
  return short.length >= 8 && s.includes(short);
}

function contradicts(sentence: string, truth: Truth, aboutStale = false): boolean {
  if (aboutStale && (STUB_CLAIM.test(sentence) || MISMATCH_CLAIM.test(sentence))) return true;
  if (truth.passing.some((t) => mentions(sentence, t)) && STUB_CLAIM.test(sentence)) return true;
  return truth.stale.some((t) => mentions(sentence, t)) && (MISMATCH_CLAIM.test(sentence) || STUB_CLAIM.test(sentence));
}

function dropContradictions(text: string, truth: Truth, aboutStale = false): string {
  return splitSentences(text)
    .filter((s) => !contradicts(s, truth, aboutStale))
    .join(" ")
    .trim();
}

// ───────────────────────────── the report ─────────────────────────────

export interface PresentContext {
  /** the account's first name (never the resume's) */
  firstName: string | null;
  /** names to replace with firstName — e.g. the resume's name */
  otherNames: string[];
  /** coding items whose low explanation match came only from notes on unfinished code */
  staleItemIds?: string[];
  /** candidate utterances analysed against unfinished code (to fix highlight notes) */
  staleTexts?: string[];
}

export function cleanProse(text: string, ctx: Pick<PresentContext, "firstName" | "otherNames">): string {
  return plainLanguage(replaceNames(text, ctx.firstName, ctx.otherNames));
}

export function presentReport(report: InterviewReport, ctx: PresentContext): InterviewReport {
  const stale = new Set(ctx.staleItemIds ?? []);
  const codingEvs = report.items
    .map((i) => (i.evaluation?.kind === "coding" ? i.evaluation : null))
    .filter((e): e is CodingEvaluation => e != null);
  const truth: Truth = {
    passing: report.items.filter((i) => i.evaluation?.kind === "coding" && i.evaluation.run.passed > 0).map((i) => i.title),
    stale: report.items.filter((i) => stale.has(i.itemId)).map((i) => i.title),
  };
  const prose = (text: string) => cleanProse(dropContradictions(text, truth), ctx);
  const list = (xs: string[]) => xs.map(prose).filter((x) => x.length > 3);
  const staleTexts = (ctx.staleTexts ?? []).map((t) => t.replace(/\s+/g, " ").trim().toLowerCase()).filter(Boolean);
  const aboutStale = (quote: string) => {
    const q = quote.replace(/\s+/g, " ").trim().toLowerCase();
    return q.length > 0 && staleTexts.some((t) => t.includes(q) || q.includes(t));
  };

  const quality = codingEvs.length ? codeQualityScore(codingEvs) : null;
  return {
    ...report,
    items: report.items.map((it) => {
      if (it.evaluation?.kind === "coding") {
        const c = it.consistency;
        const consistency = c == null || (stale.has(it.itemId) && c < 50) ? null : c / 100;
        return { ...it, summary: codingSummary(it.evaluation, consistency) };
      }
      return { ...it, summary: cleanProse(it.summary, ctx) };
    }),
    dimensions: report.dimensions.map((d) => {
      if (d.key === "code_quality" && codingEvs.length) {
        return quality == null
          ? { ...d, score: null, detail: "Not measured — none of the submitted code passed a test yet." }
          : { ...d, score: Math.round(quality * 100), detail: cleanProse(d.detail, ctx) };
      }
      // behavioral stories were scored as "CS fundamentals" by older versions
      if (d.key === "fundamentals" && report.mode === "behavioral") return { ...d, label: "Story structure", detail: cleanProse(d.detail, ctx) };
      return { ...d, detail: cleanProse(d.detail, ctx) };
    }),
    understanding: { ...report.understanding, explanation: prose(report.understanding.explanation) },
    narrative: prose(report.narrative),
    strengths: list(report.strengths),
    weaknesses: list(report.weaknesses),
    recommendations: list(report.recommendations),
    highlights: report.highlights.map((h) => {
      const note = cleanProse(dropContradictions(h.note, truth, aboutStale(h.text)), ctx);
      return { ...h, text: replaceNames(h.text, ctx.firstName, ctx.otherNames), note: note || "A clear moment from your explanation." };
    }),
  };
}
