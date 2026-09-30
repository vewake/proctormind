import "server-only";
import type { ComplexityClass, Language } from "@/lib/types";

/**
 * Cheap, deterministic facts about the candidate's code and speech. Used by the scripted interviewer,
 * the heuristic turn analysis and (as hints) the LLM prompt. Approximate by design — they only need to
 * be right often enough to ask a good question ("you said linear, but there's a nested loop").
 */

export interface CodeFacts {
  lines: number;
  /** deepest nesting of loops (for/while/forEach/comprehensions) */
  loopDepth: number;
  sorts: boolean;
  usesHash: boolean;
  usesHeap: boolean;
  usesQueue: boolean;
  recursive: boolean;
  binarySearch: boolean;
  /** static guess of the time complexity from the loop structure */
  staticGuess: ComplexityClass;
}

const LOOP_LINE = /^\s*(?:for|while|do)\b|\.forEach\s*\(|\bfor\s+\w+(?:\s*,\s*\w+)?\s+in\b/;

export function analyzeCode(code: string, language: Language): CodeFacts {
  const src = stripComments(code, language);
  const rawLines = src.split("\n");
  const lines = rawLines.filter((l) => l.trim().length > 0);

  // indentation-based loop nesting (works for Python and for reasonably formatted brace languages)
  const stack: { indent: number; loop: boolean }[] = [];
  let loopDepth = 0;
  for (const line of lines) {
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (trimmed === "}" || trimmed === "};" || trimmed === "end") continue;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const comprehensionLoops = language === "python" ? countComprehensionLoops(trimmed) : 0;
    const isLoop = LOOP_LINE.test(line) && !/^\s*(?:#|\/\/)/.test(line);
    const enclosing = stack.filter((s) => s.loop).length;
    if (isLoop) loopDepth = Math.max(loopDepth, enclosing + 1 + Math.max(0, comprehensionLoops - 1));
    else if (comprehensionLoops > 0) loopDepth = Math.max(loopDepth, enclosing + comprehensionLoops);
    stack.push({ indent, loop: isLoop });
  }

  const sorts = /\bsorted\s*\(|\.sort\s*\(|\bsort\s*\(|Arrays\.sort|Collections\.sort|std::sort/.test(src);
  const usesHash =
    /\bdict\s*\(|\bset\s*\(|defaultdict|Counter\s*\(|\bnew\s+(?:Map|Set|HashMap|HashSet|LinkedHashMap|TreeMap)\b|unordered_(?:map|set)|\bstd::(?:map|set)\b|\{\s*\}|=\s*\{\s*$|\bin\s+seen\b|\.has\(|\.get\(|\.containsKey\(|\.count\(/.test(
      src,
    );
  const usesHeap = /heapq|PriorityQueue|priority_queue|\bheap\b/i.test(src);
  const usesQueue = /deque|Queue|queue<|\.shift\(\)|popleft/.test(src);
  const binarySearch = /bisect|binary_?search|\bmid\b\s*=|lower_bound|upper_bound|Arrays\.binarySearch/i.test(src);
  const recursive = detectRecursion(src, language);

  let staticGuess: ComplexityClass = "unknown";
  if (lines.length >= 3) {
    if (loopDepth >= 3) staticGuess = "O(n^3)";
    else if (loopDepth === 2) staticGuess = "O(n^2)";
    else if (sorts) staticGuess = "O(n log n)";
    else if (loopDepth === 1) staticGuess = binarySearch ? "O(n log n)" : "O(n)";
    else if (binarySearch) staticGuess = "O(log n)";
    else if (!recursive) staticGuess = "O(1)";
  }
  return { lines: lines.length, loopDepth, sorts, usesHash, usesHeap, usesQueue, recursive, binarySearch, staticGuess };
}

function countComprehensionLoops(line: string): number {
  if (!/[[({]/.test(line)) return 0;
  const inBrackets = line.match(/[[({][^\])}]*\bfor\b[^\])}]*[\])}]/g);
  if (!inBrackets) return 0;
  return Math.max(...inBrackets.map((m) => (m.match(/\bfor\b/g) ?? []).length));
}

function stripComments(code: string, language: Language): string {
  if (language === "python") return code.replace(/#.*$/gm, "").replace(/("""|''')[\s\S]*?\1/g, "");
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

function detectRecursion(src: string, language: Language): boolean {
  const names = new Set<string>();
  const defRe =
    language === "python"
      ? /\bdef\s+(\w+)\s*\(/g
      : language === "javascript"
        ? /\bfunction\s+(\w+)\s*\(|\b(?:const|let|var)\s+(\w+)\s*=\s*(?:\([^)]*\)|\w+)\s*=>/g
        : /\b(?:static\s+)?(?:[\w<>[\],\s]+?)\s+(\w+)\s*\([^;{)]*\)\s*(?:const\s*)?\{/g;
  for (const m of src.matchAll(defRe)) {
    const n = m[1] ?? m[2];
    if (n && !["main", "if", "for", "while", "switch", "catch"].includes(n)) names.add(n);
  }
  for (const n of names) {
    const calls = src.match(new RegExp(`\\b${n}\\s*\\(`, "g"))?.length ?? 0;
    if (calls >= 2) {
      // one occurrence is the definition; a second one inside its own body is (likely) recursion
      const defIdx = src.search(new RegExp(`\\b${n}\\s*\\(`));
      const rest = src.slice(defIdx + n.length);
      const nextDef = language === "python" ? rest.search(/\n(?:def|class)\s/) : -1;
      const body = nextDef > 0 ? rest.slice(0, nextDef) : rest;
      if (new RegExp(`\\b${n}\\s*\\(`).test(body)) return true;
    }
  }
  return false;
}

// ───────────────────────────── complexity claims in speech ─────────────────────────────

const CLASS_ORDER: ComplexityClass[] = ["O(1)", "O(log n)", "O(n)", "O(n log n)", "O(n^2)", "O(n^3)", "O(2^n)"];

export function complexityRank(c: ComplexityClass | string | null | undefined): number {
  if (!c) return -1;
  return CLASS_ORDER.indexOf(normalizeComplexity(c) ?? "unknown");
}

/** "O(n log n)", "n log n", "nlogn", "O(N^2)", "n squared", "O(n*m)" → a ComplexityClass (or null). */
export function normalizeComplexity(raw: string): ComplexityClass | null {
  const s = raw
    .toLowerCase()
    .replace(/big\s*o/g, "o")
    .replace(/\s+/g, " ")
    .replace(/[()]/g, " ")
    .replace(/^\s*o\s*(?:of\s*)?/, "")
    .trim();
  if (!s) return null;
  if (/^(1|one|constant|k)$/.test(s)) return "O(1)";
  if (/^(log ?n|logarithmic|log of n|log)$/.test(s)) return "O(log n)";
  if (/^(n ?log ?n|n log of n|n times log n|n \* log n|nlogn|m log m|k log n|n log k)$/.test(s)) return "O(n log n)";
  if (/^(n|m|linear|n \+ m|n plus m|v \+ e|v plus e|m \+ n|m plus n|2n|two n|k)$/.test(s)) return "O(n)";
  if (/^(n ?\^ ?2|n2|n squared|n square|quadratic|n \* n|n times n|n \* m|n times m|m times n|m \* n|nm|mn)$/.test(s))
    return "O(n^2)";
  if (/^(n ?\^ ?3|n3|n cubed|cubic)$/.test(s)) return "O(n^3)";
  if (/^(2 ?\^ ?n|two to the n|2 to the n|exponential|2 to the power n)$/.test(s)) return "O(2^n)";
  return null;
}

/**
 * The first TIME complexity the candidate states in an utterance (space-complexity mentions are skipped).
 * Handles "O(n)", "o of n log n", "big O of n squared", "linear time", "quadratic", "n log n".
 */
export function extractComplexityClaim(utterance: string): ComplexityClass | null {
  const text = utterance.toLowerCase();
  const patterns: RegExp[] = [
    /\b(?:big\s*)?o\s*\(\s*([^)]{1,16})\)/g,
    /\b(?:big\s*)?o\s+of\s+((?:n\s*log\s*n|log\s*n|n\s+(?:squared|square|cubed)|n\s*\^\s*\d|n\s+times\s+[nm]|[nmk]\s+plus\s+[nmk]|two\s+to\s+the\s+n|2\s+to\s+the\s+n|one|1|constant|n|m|k)\b)/g,
    /\b(linear|quadratic|cubic|logarithmic|exponential|constant)\s+(?:time|space|complexity|runtime|solution|algorithm)\b/g,
    /\b(n\s*log\s*n|n\s+squared)\b/g,
  ];
  let best: { idx: number; cls: ComplexityClass } | null = null;
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const idx = m.index ?? 0;
      const before = text.slice(Math.max(0, idx - 28), idx);
      const phrase = m[0];
      if (/\bspace\b|\bmemory\b/.test(before) || /\bspace\b/.test(phrase)) continue;
      const cls = normalizeComplexity(m[1]);
      if (cls && (!best || idx < best.idx)) best = { idx, cls };
    }
  }
  return best?.cls ?? null;
}

/** Human, speakable form: "O(n log n)" → "O of n log n". */
export function speakComplexity(c: string): string {
  return c
    .replace(/O\(\s*1\s*\)/g, "constant")
    .replace(/O\(([^)]+)\)/g, (_m, inner: string) =>
      "O of " +
      inner
        .replace(/\^2/g, " squared")
        .replace(/\^3/g, " cubed")
        .replace(/2\^n/g, "two to the n")
        .replace(/\*/g, " times ")
        .replace(/\+/g, " plus ")
        .replace(/\s+/g, " ")
        .trim(),
    );
}

// ───────────────────────────── small text utils ─────────────────────────────

const STOP = new Set(
  "the a an and or but if then so to of in on at for with by from as is are was were be been it its this that these those you your we our they their i me my what how why when where which who whom do does did can could would should will shall may might must have has had not no yes about into over under than too very just also more most any some each other such only own same both few there here all out up down off again further once let lets let's think tell walk through".split(
    " ",
  ),
);

export function contentWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

/** fraction of `needle`'s content words that appear in `haystack` (0..1) */
export function overlap(needle: string, haystack: string): number {
  const n = [...new Set(contentWords(needle))];
  if (n.length === 0) return 0;
  const h = new Set(contentWords(haystack).map(stem));
  return n.filter((w) => h.has(stem(w))).length / n.length;
}

function stem(w: string): string {
  return w.replace(/(ing|ed|es|s)$/, "");
}

/** Deterministic 32-bit hash (FNV-1a) — picks template variants and sampling decisions reproducibly. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] || "there";
}

export function truncate(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + "…";
}

/** strip markdown so statements read as plain prose in a prompt */
export function plainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[*_#>]+/g, "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * True while the editor still holds (essentially) the starter template: at most one meaningful
 * line added or changed. Explanations given in this phase are plans, not descriptions of code.
 */
export function isUntouchedStarter(code: string, starter: string | null | undefined): boolean {
  if (!code.trim()) return true;
  if (!starter) return false;
  const norm = (s: string) =>
    s
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !/^(#|\/\/|\/\*|\*)/.test(l));
  const base = new Set(norm(starter));
  const added = norm(code).filter((l) => !base.has(l));
  return added.length <= 1;
}
