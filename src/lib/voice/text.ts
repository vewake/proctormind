"use client";

/**
 * Splits streamed LLM deltas into speakable sentences: a sentence ends at . ? ! (or …) followed by
 * whitespace, once at least `minChars` have accumulated (short fragments like "Okay." merge with the next).
 */
export class SentenceSplitter {
  private buf = "";
  constructor(private readonly minChars = 20) {}

  push(delta: string): string[] {
    this.buf += delta;
    const out: string[] = [];
    let from = 0;
    const re = /[.?!…]+["”')\]]?(?=\s)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(this.buf))) {
      const end = m.index + m[0].length;
      const candidate = this.buf.slice(from, end).trim();
      // don't split decimals / abbreviations like "e.g." or single letters ("O(n). ")
      if (candidate.length < this.minChars || /\b(?:e\.g|i\.e|vs|etc|Mr|Ms|Dr)\.$/i.test(candidate)) continue;
      out.push(candidate);
      from = end;
    }
    this.buf = this.buf.slice(from);
    return out;
  }

  flush(): string | null {
    const rest = this.buf.trim();
    this.buf = "";
    return rest || null;
  }
}

/**
 * Normalizes interviewer text for a TTS voice (complexities, symbols, code-ish notation). Speech path ONLY —
 * captions and the transcript keep the natural written form ("O(n log n)", "10^5", "a[i]").
 */
export function speakable(text: string): string {
  return (
    text
      .replace(/\bO\(\s*1\s*\)/g, "O of one")
      .replace(/\bO\(([^)]{1,20})\)/g, (_m, inner: string) =>
        "O of " +
        inner
          .replace(/\^\s*2|²/g, " squared")
          .replace(/\^\s*3|³/g, " cubed")
          .replace(/2\s*\^\s*n/g, "two to the n")
          .replace(/\*/g, " times ")
          .replace(/\+/g, " plus ")
          .replace(/\s+/g, " ")
          .trim(),
      )
      // arithmetic and code notation a voice would otherwise read symbol by symbol (conservative: only
      // patterns that are unambiguous in an interviewer's sentence)
      .replace(/(\d)\s*[·×]\s*(?=\d)/g, "$1 times ")
      .replace(/\b(\d+|[A-Za-z])\s*\*\s*(?=(?:\d+|[A-Za-z])\b)/g, "$1 times ")
      .replace(/\b(\w+)\s*\^\s*2\b|\b(\w+)²/g, (_m, a?: string, b?: string) => `${a ?? b} squared`)
      .replace(/\b(\w+)\s*\^\s*3\b|\b(\w+)³/g, (_m, a?: string, b?: string) => `${a ?? b} cubed`)
      .replace(/\b(\w+)\s*\^\s*(?:\(\s*(-?\w+)\s*\)|(-?\w+))/g, (_m, base: string, a?: string, b?: string) => `${base} to the ${a ?? b}`)
      .replace(/\b([A-Za-z_]\w*)((?:\[[^\][]{1,16}\])+)/g, (_m, name: string, idx: string) => {
        const parts = idx
          .slice(1, -1)
          .split("][")
          .map((p) => p.replace(/\s*\+\s*/g, " plus ").replace(/\s*-\s*/g, " minus ").trim());
        return `${name} of ${parts.join(", ")}`;
      })
      .replace(/\s*!==?\s*/g, " not equal to ")
      .replace(/\s*===?\s*/g, " equals ")
      .replace(/\s*(?:<=|≤)\s*/g, " less than or equal to ")
      .replace(/\s*(?:>=|≥)\s*/g, " greater than or equal to ")
      .replace(/\s*≠\s*/g, " not equal to ")
      .replace(/\s*(?:->|→|=>)\s*/g, " to ")
      .replace(/\s*&&\s*/g, " and ")
      .replace(/\s*\|\|\s*/g, " or ")
      .replace(/(\w)\s+<\s+(?=\w)/g, "$1 less than ")
      .replace(/(\w)\s+>\s+(?=\w)/g, "$1 greater than ")
      .replace(/(\w)\s+%\s+(?=\w)/g, "$1 mod ")
      // markdown leftovers; snake_case reads as words
      .replace(/(\w)_(?=\w)/g, "$1 ")
      .replace(/[*#`_~]/g, "")
      .replace(/\be\.g\./gi, "for example")
      .replace(/\bi\.e\./gi, "that is")
      .replace(/\s+/g, " ")
      .trim()
  );
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

function editDistanceAtMost1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/**
 * How much of a transcript is (fuzzy) echo of what the interviewer just said.
 * A token matches if it appears in the spoken text exactly, within edit distance 1 (≥ 4 chars),
 * or shares a 4-char prefix — STT of speaker echo is often slightly off.
 */
export interface EchoScore {
  tokens: number;
  matched: number;
  nonEcho: number;
  /** fraction of words found anywhere in Mira's text (weak: common words match everything) */
  fraction: number;
  /** consecutive word pairs of the transcript that also occur, in order, in Mira's text */
  bigrams: number;
  bigramMatched: number;
  /** the strong signal: echo reproduces Mira's word ORDER; a candidate rarely does */
  bigramFraction: number;
}

export function echoMatch(transcript: string, spoken: string): EchoScore {
  const t = tokenize(transcript);
  if (t.length === 0) return { tokens: 0, matched: 0, nonEcho: 0, fraction: 0, bigrams: 0, bigramMatched: 0, bigramFraction: 0 };
  const s = tokenize(spoken);
  const exact = new Set(s);
  let matched = 0;
  for (const w of t) {
    if (exact.has(w)) matched++;
    else if (w.length >= 4 && s.some((x) => x.length >= 4 && (editDistanceAtMost1(w, x) || (w.slice(0, 4) === x.slice(0, 4) && Math.abs(w.length - x.length) <= 3))))
      matched++;
  }
  const pairs = new Set<string>();
  for (let i = 1; i < s.length; i++) pairs.add(`${s[i - 1]} ${s[i]}`);
  let bigrams = 0;
  let bigramMatched = 0;
  for (let i = 1; i < t.length; i++) {
    bigrams++;
    if (pairs.has(`${t[i - 1]} ${t[i]}`)) bigramMatched++;
  }
  return {
    tokens: t.length,
    matched,
    nonEcho: t.length - matched,
    fraction: matched / t.length,
    bigrams,
    bigramMatched,
    bigramFraction: bigrams ? bigramMatched / bigrams : 0,
  };
}

/** Utterances that look unfinished — wait longer before handing them to the interviewer. (Lives in @/lib/intent.) */
export { looksIncomplete } from "@/lib/intent";

/** hesitation sounds — never an answer on their own */
const HESITATIONS = new Set(["um", "uh", "umm", "uhh", "uhm", "hmm", "hm", "mm", "mmm", "er", "erm", "ah", "eh"]);
/** words that don't claim the floor on their own (backchannels / noise transcriptions) */
export const BACKCHANNEL = new Set([
  ...HESITATIONS,
  "yeah",
  "yes",
  "yep",
  "ok",
  "okay",
  "mhm",
  "mmhmm",
  "uhhuh",
  "huh",
  "right",
  "sure",
  "oh",
]);
/** acknowledgements that just accept what Mira said ("okay thanks", "sounds good") */
const ACKS = new Set([...BACKCHANNEL, "thanks", "thank", "you", "cool", "great", "alright", "fine", "perfect", "got", "it", "sounds", "good", "go", "ahead", "please", "no", "problem"]);

function words(text: string): string[] {
  return tokenize(text.replace(/-/g, ""));
}

/** "Um." / "Hmm…" — a hesitation sound with nothing else */
export function isHesitationOnly(text: string): boolean {
  const w = words(text);
  return w.length > 0 && w.length <= 3 && w.every((x) => HESITATIONS.has(x));
}

/** a filler that doesn't take the floor: ≤ 2 words, all backchannel ("yeah", "mm-hmm okay") */
export function isBackchannelOnly(text: string): boolean {
  const w = words(text);
  return w.length > 0 && w.length <= 2 && w.every((x) => BACKCHANNEL.has(x));
}

/** a short acknowledgement ("okay thanks", "sure, go ahead") — nothing that asks for anything */
export function isAckOnly(text: string): boolean {
  const w = words(text);
  if (w.length === 0 || w.length > 4) return false;
  if (w.includes("no") && !(w.includes("problem"))) return false;
  return w.every((x) => ACKS.has(x));
}

/**
 * Display normalization of spoken complexity for captions and the stored transcript:
 * "O of n log n" → "O(n log n)", "O of one" → "O(1)", "n squared" → "n^2". The output stays parseable by
 * the server's extractComplexityClaim.
 */
export function normalizeComplexityText(text: string): string {
  return text
    .replace(/\b[Bb]ig[- ]?[Oo] of\b/g, "O of")
    .replace(/\b[Oo] of (?:one|1|constant)\b/g, "O(1)")
    .replace(
      /\b[Oo] of (n log n|n log of n|log n|n squared|n square|n cubed|n times m|n plus m|m plus n|v plus e|two to the n|2 to the n|n|m|k)\b/g,
      (_m, inner: string) =>
        `O(${inner
          .replace(" log of ", " log ")
          .replace(/ squared| square/, "^2")
          .replace(" cubed", "^3")
          .replace(/two to the n|2 to the n/, "2^n")
          .replace(" times ", " * ")
          .replace(" plus ", " + ")})`,
    )
    .replace(/\bn squared\b/g, "n^2");
}

/**
 * Chunks streamed LLM text for streaming TTS: the FIRST chunk of a reply may end at a clause boundary
 * (", ; : —") once it has ≥ 28 chars, so audio starts sooner; later chunks end at sentence boundaries.
 */
export class SpeechChunker {
  private buf = "";
  private emitted = 0;

  push(delta: string): string[] {
    this.buf += delta;
    const out: string[] = [];
    for (;;) {
      const sentence = /^[\s\S]*?[.?!…]+["”')\]]?(?=\s)/.exec(this.buf);
      if (sentence && sentence[0].trim().length >= 20) {
        out.push(sentence[0].trim());
        this.buf = this.buf.slice(sentence[0].length);
        this.emitted++;
        continue;
      }
      if (this.emitted === 0) {
        const clause = /^[\s\S]{28,}?[,;:—–](?=\s)/.exec(this.buf);
        if (clause) {
          out.push(clause[0].trim());
          this.buf = this.buf.slice(clause[0].length);
          this.emitted++;
          continue;
        }
      }
      break;
    }
    return out;
  }

  flush(): string | null {
    const rest = this.buf.trim();
    this.buf = "";
    return rest || null;
  }
}
