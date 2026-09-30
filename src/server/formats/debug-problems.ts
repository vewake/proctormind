import "server-only";
import type { CodingProblem } from "@/lib/types";
import { defineCoding, Tokens } from "../bank/coding/_kit";
import { pick, randInt, randomWord, type Rng } from "../bank/rng";

/*
 * LABS-ONLY coding problems — the sources of the curated "fix the bug" exercises (debug-bank.ts).
 *
 * These are deliberately NOT part of the question bank (allBankItems / getBankItem), so the interview engine
 * can never serve them: the debug lab reveals the fixed program and runs hidden tests on demand, which would
 * hand out a reference solution and a hidden-test oracle for any interview question it was built from. Each
 * one is its own problem (own statement, I/O, answers and seeded tests), not a re-titled bank problem, so a
 * revealed fix is not a drop-in solution for anything an interview asks.
 *
 * Expected outputs are computed from the TypeScript references (lazily, via the bank's authoring kit). Tests
 * stay small enough for quick lab runs while still reaching the edge cases the planted bugs miss.
 */

const NONE = { python: "", javascript: "", cpp: "", java: "" };

// ───────────────────────────── steepest battery drop ─────────────────────────────

function dropReference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  let highest = -Infinity;
  let best = 0;
  for (let i = 0; i < n; i++) {
    const v = t.int();
    if (highest - v > best) best = highest - v;
    if (v > highest) highest = v;
  }
  return String(best);
}

function dropGenerate(rng: Rng, n: number): string {
  const hi = n <= 10 ? 20 : 1_000_000_000;
  return `${n}\n${Array.from({ length: n }, () => randInt(rng, 0, hi)).join(" ")}\n`;
}

const batteryDrop = defineCoding({
  id: "lab-steepest-battery-drop",
  title: "Steepest Battery Drop",
  difficulty: 1,
  topics: ["arrays", "greedy"],
  tags: ["arrays", "greedy", "algorithms", "embedded", "data"],
  statement: `
A fleet-management service logs the charge of a delivery robot's battery once an hour. To spot failing cells
it wants the **largest drop**: the biggest value of an earlier reading minus a strictly later reading.

Print the largest drop, or \`0\` if the charge never goes down.
`,
  inputFormat: `
The first line contains an integer \`n\` — the number of readings.
The second line contains \`n\` integers — the readings in chronological order.
`,
  outputFormat: "Print a single integer — the largest drop (0 if the charge never drops).",
  constraints: ["1 ≤ n ≤ 10^5", "0 ≤ reading ≤ 10^9"],
  examples: [
    { input: "6\n7 9 5 8 2 4", output: "7", explanation: "From 9 in hour 2 down to 2 in hour 5." },
    { input: "4\n3 5 6 8", output: "0", explanation: "The charge only rises." },
  ],
  starterCode: NONE,
  optimal: { time: "O(n)", space: "O(1)", approach: "Scan once, keeping the highest reading so far; the best drop ending at each hour is highest − reading." },
  followUps: ["How would you also report the two hours of the drop?"],
  hints: ["For each reading, which earlier reading gives the biggest drop?"],
  timeLimitMs: 2000,
  reference: dropReference,
  generate: dropGenerate,
  edgeCases: ["1\n5\n", "2\n9 1\n", "5\n5 6 7 8 1\n", "5\n4 4 4 4 4\n", "6\n1000000000 0 1000000000 0 1000000000 0\n"],
  randomSizes: [10, 50, 1000, 20000],
  large: [
    60000,
    (rng) => {
      // rises steadily, then crashes in the very last hour
      const n = 60000;
      const a = Array.from({ length: n }, (_, i) => i * 10_000 + randInt(rng, 0, 9_999));
      a[n - 1] = 0;
      return `${n}\n${a.join(" ")}\n`;
    },
  ],
});

// ───────────────────────────── snippet nesting depth ─────────────────────────────

const OPEN = "([{";
const CLOSE = ")]}";

function nestingDepth(s: string): number {
  const stack: string[] = [];
  let depth = 0;
  for (const ch of s) {
    const o = OPEN.indexOf(ch);
    if (o >= 0) {
      stack.push(CLOSE[o]);
      depth = Math.max(depth, stack.length);
    } else if (stack.pop() !== ch) return -1;
  }
  return stack.length === 0 ? depth : -1;
}

function depthReference(input: string): string {
  const t = Tokens.of(input);
  const k = t.int();
  return Array.from({ length: k }, () => String(nestingDepth(t.str()))).join(" ");
}

/** A balanced bracket string of (about) `len` characters. */
function balancedBrackets(rng: Rng, len: number): string {
  const half = Math.max(1, Math.floor(len / 2));
  const out: string[] = [];
  const stack: string[] = [];
  let opened = 0;
  while (out.length < half * 2) {
    if (opened < half && (stack.length === 0 || rng() < 0.55)) {
      const o = randInt(rng, 0, 2);
      out.push(OPEN[o]);
      stack.push(CLOSE[o]);
      opened++;
    } else out.push(stack.pop() as string);
  }
  return out.join("");
}

function snippet(rng: Rng, maxLen: number): string {
  const s = balancedBrackets(rng, randInt(rng, 1, Math.max(1, maxLen)));
  const r = rng();
  if (r < 0.5) return s;
  if (r < 0.7) return rng() < 0.5 ? s + OPEN[randInt(rng, 0, 2)] : OPEN[randInt(rng, 0, 2)] + s; // never closed
  if (r < 0.85) {
    const chars = s.split("");
    chars[randInt(rng, 0, chars.length - 1)] = "([{)]}"[randInt(rng, 0, 5)];
    return chars.join("");
  }
  return Array.from({ length: randInt(rng, 1, Math.max(1, maxLen)) }, () => "([{)]}"[randInt(rng, 0, 5)]).join("");
}

function depthGenerate(rng: Rng, n: number): string {
  const maxLen = n <= 10 ? 6 : n <= 1000 ? 30 : 200;
  const strings: string[] = [];
  let total = 0;
  while (total < n) {
    const s = snippet(rng, maxLen);
    strings.push(s);
    total += s.length;
  }
  return `${strings.length}\n${strings.join(" ")}\n`;
}

const nesting = defineCoding({
  id: "lab-snippet-nesting-depth",
  title: "Snippet Nesting Depth",
  difficulty: 1,
  topics: ["stack", "strings"],
  tags: ["stack", "strings", "data-structures", "frontend"],
  statement: `
A template linter measures how deeply each snippet nests its brackets \`()\`, \`[]\` and \`{}\`. For every
snippet, print its **maximum nesting depth** if its brackets are balanced (every opener is closed by the
matching closer, in the right order), or \`-1\` if they are not.
`,
  inputFormat: `
The first line contains an integer \`k\` — the number of snippets.
The second line contains \`k\` snippets separated by spaces; each consists only of the characters \`()[]{}\`.
`,
  outputFormat: "Print `k` integers separated by spaces — the depth of each snippet, or -1 when it is unbalanced.",
  constraints: ["1 ≤ k ≤ 10^4", "Each snippet has length ≥ 1", "The total length of all snippets is at most 10^5"],
  examples: [
    { input: "3\n([]) {[()]} (]", output: "2 3 -1", explanation: "The third snippet closes `(` with `]`." },
    { input: "3\n(( () []", output: "-1 1 1", explanation: "The first snippet is never closed; the other two are balanced." },
  ],
  starterCode: NONE,
  optimal: { time: "O(n)", space: "O(longest snippet)", approach: "A fresh stack per snippet; the depth is the largest stack size seen. n is the total length of all snippets." },
  followUps: ["How would you report the position of the first bracket that breaks the balance?"],
  hints: ["Check that each snippet really starts from an empty stack."],
  timeLimitMs: 2000,
  reference: depthReference,
  generate: depthGenerate,
  edgeCases: ["1\n(\n", "1\n)\n", "2\n[ []\n", "3\n{} (( {}\n", "1\n((((()))))\n", "4\n)( ([)] {} [\n"],
  randomSizes: [10, 60, 800, 8000],
  large: [40000],
});

// ───────────────────────────── longest continuous visit ─────────────────────────────

function visitReference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const iv: [number, number][] = [];
  for (let i = 0; i < n; i++) iv.push([t.int(), t.int()]);
  iv.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let visits = 0;
  let longest = 0;
  let [curS, curE] = iv[0];
  for (let i = 1; i < n; i++) {
    const [s, e] = iv[i];
    if (s <= curE) curE = Math.max(curE, e);
    else {
      visits++;
      longest = Math.max(longest, curE - curS);
      curS = s;
      curE = e;
    }
  }
  visits++;
  longest = Math.max(longest, curE - curS);
  return `${visits} ${longest}`;
}

function visitGenerate(rng: Rng, n: number): string {
  const span = n <= 8 ? 20 : rng() < 0.5 ? Math.max(10, n * 3) : 1_000_000_000;
  const maxLen = n <= 8 ? 6 : Math.max(1, Math.floor(span / Math.max(1, n)) * randInt(rng, 1, 3));
  const lines: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = randInt(rng, 0, span);
    lines.push(`${s} ${Math.min(1_000_000_000, s + randInt(rng, 0, maxLen))}`);
  }
  return `${n}\n${lines.join("\n")}\n`;
}

const longestVisit = defineCoding({
  id: "lab-longest-visit",
  title: "Longest Continuous Visit",
  difficulty: 2,
  topics: ["intervals", "sorting", "greedy"],
  tags: ["intervals", "sorting", "greedy", "backend", "data"],
  statement: `
A streaming service records every playback session as \`[start, end]\` (seconds since midnight), unsorted.
Sessions that overlap or touch — one starts at or before the moment another ends — belong to the same
**visit**; merging is transitive.

Print the number of visits and the length \`e − s\` of the **longest** visit \`[s, e]\`.
`,
  inputFormat: `
The first line contains an integer \`n\` — the number of sessions.
Each of the next \`n\` lines contains two integers \`start end\`.
`,
  outputFormat: "Print two integers separated by a space: the number of visits and the length of the longest visit.",
  constraints: ["1 ≤ n ≤ 10^5", "0 ≤ start ≤ end ≤ 10^9"],
  examples: [
    {
      input: "4\n1 3\n8 10\n2 6\n10 12",
      output: "2 5",
      explanation: "[1, 3] and [2, 6] form [1, 6]; [8, 10] and [10, 12] touch and form [8, 12]. The longest lasts 5 s.",
    },
    { input: "3\n5 9\n0 2\n3 4", output: "3 4", explanation: "No two sessions meet; [5, 9] is the longest." },
  ],
  starterCode: NONE,
  optimal: { time: "O(n log n)", space: "O(n)", approach: "Sort by start and sweep, extending the current visit while the next session starts at or before its end." },
  followUps: ["What changes if the sessions arrive as a stream, already sorted by start?"],
  hints: ["What happens when one session ends exactly when the next begins — or sits entirely inside another?"],
  timeLimitMs: 3000,
  reference: visitReference,
  generate: visitGenerate,
  edgeCases: ["1\n7 7\n", "2\n1 10\n2 3\n", "3\n0 5\n5 5\n5 9\n", "3\n0 1\n1 2\n3 3\n", "2\n0 1000000000\n0 1000000000\n"],
  randomSizes: [8, 50, 1000, 20000],
  large: [60000],
});

// ───────────────────────────── log line packing ─────────────────────────────

function packLine(s: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (j < s.length && s[j] === s[i]) j++;
    parts.push(String(j - i), s[i]);
    i = j;
  }
  const packed = parts.join("");
  return packed.length < s.length ? packed : s;
}

function packReference(input: string): string {
  const t = Tokens.of(input);
  const k = t.int();
  return Array.from({ length: k }, () => packLine(t.str())).join("\n");
}

function packedLine(rng: Rng, len: number): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz".slice(0, randInt(rng, 2, 26));
  const r = rng();
  const maxRun = r < 0.35 ? 2 : r < 0.7 ? 6 : Math.max(2, len);
  let s = "";
  let prev = "";
  while (s.length < len) {
    let ch = alphabet[randInt(rng, 0, alphabet.length - 1)];
    if (ch === prev) ch = alphabet[(alphabet.indexOf(ch) + 1) % alphabet.length];
    s += ch.repeat(Math.min(len - s.length, randInt(rng, 1, maxRun)));
    prev = ch;
  }
  return s;
}

function packGenerate(rng: Rng, n: number): string {
  const maxLen = n <= 10 ? 6 : n <= 1000 ? 40 : 400;
  const lines: string[] = [];
  let total = 0;
  while (total < n) {
    const s = packedLine(rng, randInt(rng, 1, maxLen));
    lines.push(s);
    total += s.length;
  }
  return `${lines.length}\n${lines.join(" ")}\n`;
}

const logPacking = defineCoding({
  id: "lab-log-line-packing",
  title: "Log Line Packing",
  difficulty: 1,
  topics: ["strings", "two-pointers"],
  tags: ["strings", "two-pointers", "logging", "backend"],
  statement: `
Before shipping logs, an agent packs each line by writing every run of a repeated character as the run
length followed by the character — \`aaaabbbcc\` becomes \`4a3b2c\`, and a single \`x\` becomes \`1x\`.

The packed form is shipped only when it is **strictly shorter** than the line; otherwise the line is shipped
unchanged. Print what is shipped for each line.
`,
  inputFormat: `
The first line contains an integer \`k\` — the number of lines.
The second line contains \`k\` lines separated by spaces; each consists of lowercase English letters.
`,
  outputFormat: "Print `k` lines — what is shipped for each input line, in order.",
  constraints: ["1 ≤ k ≤ 10^4", "Each line has length ≥ 1", "The total length of all lines is at most 10^5"],
  examples: [
    { input: "2\nabcd xyz", output: "abcd\nxyz", explanation: "Packing would double their length (`1a1b1c1d`), so they ship as they are." },
    { input: "1\naaaabbbcc", output: "4a3b2c", explanation: "6 characters instead of 9." },
  ],
  starterCode: NONE,
  optimal: { time: "O(n)", space: "O(line length)", approach: "One pass per line collecting runs; compare the packed length with the original. n is the total length of all lines." },
  followUps: ["How would you unpack a shipped line, and is every shipped line unambiguous?"],
  hints: ["Check what happens to the very last run of each line, then re-read the rule for when the packed form ships."],
  timeLimitMs: 2000,
  reference: packReference,
  generate: packGenerate,
  edgeCases: ["1\na\n", "1\naabb\n", "1\nzzzzzzzzzzzz\n", "3\naab aaab abbbbbbbbbbbbbbbbbbbc\n", "2\naabbcc aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n"],
  randomSizes: [10, 60, 1000, 10000],
  large: [60000],
});

// ───────────────────────────── cold-storage windows ─────────────────────────────

function coldReference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const thr = t.int();
  const a = t.ints(n);
  const target = thr * k;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    sum += a[i];
    if (i >= k) sum -= a[i - k];
    if (i >= k - 1 && sum < target) count++;
  }
  return String(count);
}

function coldGenerate(rng: Rng, n: number): string {
  const k = randInt(rng, 1, n);
  const bound = n <= 10 ? 5 : rng() < 0.5 ? 50 : 1_000_000;
  const a = Array.from({ length: n }, () => randInt(rng, -bound, bound));
  const thr = randInt(rng, -Math.ceil(bound / 4), Math.ceil(bound / 4));
  return `${n} ${k} ${thr}\n${a.join(" ")}\n`;
}

const coldWindows = defineCoding({
  id: "lab-cold-storage-windows",
  title: "Cold-Storage Windows",
  difficulty: 2,
  topics: ["sliding-window", "prefix-sum", "arrays"],
  tags: ["sliding-window", "prefix-sum", "arrays", "streaming", "embedded"],
  statement: `
A cold-storage monitor records one temperature reading per second, in thousandths of a degree. A window of
\`k\` consecutive readings is **cold** when its average is **strictly below** \`t\`. Windows overlap: \`n\`
readings have \`n − k + 1\` windows.

Count the cold windows. Averages can be fractional — compare them exactly.
`,
  inputFormat: `
The first line contains three integers \`n k t\`.
The second line contains \`n\` integers — the readings in order.
`,
  outputFormat: "Print a single integer — the number of windows whose average is strictly below `t`.",
  constraints: ["1 ≤ k ≤ n ≤ 10^5", "−10^6 ≤ reading ≤ 10^6", "−10^6 ≤ t ≤ 10^6"],
  examples: [
    { input: "6 3 5\n4 6 5 2 9 7", output: "1", explanation: "Window sums 15, 13, 16, 18 against 3·5 = 15: only the second is below." },
    { input: "5 2 -1\n-4 -2 0 2 -6", output: "2", explanation: "Averages −3, −1, 1, −2: two are below −1." },
  ],
  starterCode: NONE,
  optimal: { time: "O(n)", space: "O(1)", approach: "Slide the window sum and compare sum < t·k in 64-bit integers." },
  followUps: ["How would you answer the same question for many different thresholds?"],
  hints: ["How big can one window's sum get? And how does C++ round a negative average?"],
  timeLimitMs: 2000,
  reference: coldReference,
  generate: coldGenerate,
  edgeCases: ["1 1 0\n0\n", "2 2 -1\n-1 -2\n", "3 3 1\n1 1 2\n", "5 1 -2\n-3 -2 -1 -2 -5\n", "3 2 -1000000\n-1000000 -1000000 -999999\n"],
  randomSizes: [10, 60, 1000, 20000],
  large: [
    50000,
    (rng) => {
      // every reading near 10^6 in one window of 20 000: the sum is about 2·10^10
      const n = 20000;
      const a = Array.from({ length: n }, () => randInt(rng, 999_990, 1_000_000));
      return `${n} ${n} 999996\n${a.join(" ")}\n`;
    },
    (rng) => {
      const n = 30000;
      const k = 5000;
      const a = Array.from({ length: n }, () => randInt(rng, 999_000, 1_000_000));
      return `${n} ${k} 999500\n${a.join(" ")}\n`;
    },
  ],
});

// ───────────────────────────── fastest stable endpoints ─────────────────────────────

interface Agg {
  name: string;
  cnt: number;
  sum: number;
}

function fastestReference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const m = t.int();
  const agg = new Map<string, Agg>();
  for (let i = 0; i < n; i++) {
    const name = t.str();
    const lat = t.int();
    const a = agg.get(name);
    if (a) {
      a.cnt++;
      a.sum += lat;
    } else agg.set(name, { name, cnt: 1, sum: lat });
  }
  const eligible = [...agg.values()].filter((a) => a.cnt >= m);
  if (eligible.length === 0) return "NONE";
  eligible.sort((a, b) => {
    const diff = a.sum * b.cnt - b.sum * a.cnt; // a.avg vs b.avg, cross-multiplied (exact below 2^53)
    if (diff !== 0) return diff;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  return eligible
    .slice(0, k)
    .map((a) => a.name)
    .join(" ");
}

const SEGMENTS = ["api", "v1", "v2", "users", "orders", "feed", "search", "auth", "cart", "items", "health", "pay", "img"];

function endpointPool(rng: Rng, size: number): string[] {
  const pool = new Set<string>();
  while (pool.size < size) {
    const depth = randInt(rng, 1, 3);
    const parts = Array.from({ length: depth }, () => (rng() < 0.8 ? pick(rng, SEGMENTS) : randomWord(rng, 1, 5, "abcdefghijklmnopqrstuvwxyz0123456789")));
    pool.add(`/${parts.join("/")}`);
  }
  return [...pool];
}

function fastestGenerate(rng: Rng, n: number): string {
  const small = n <= 8;
  const pool = endpointPool(rng, small ? randInt(rng, 1, 3) : randInt(rng, 1, Math.max(1, Math.floor(n / 4))));
  const maxLat = small || rng() < 0.4 ? 4 : 10000;
  const k = randInt(rng, 1, Math.min(n, small ? 3 : 20));
  const m = randInt(rng, 1, small ? 3 : Math.max(1, Math.floor(n / pool.length)));
  const lines = Array.from({ length: n }, () => `${pick(rng, pool)} ${randInt(rng, 1, maxLat)}`);
  return `${n} ${k} ${m}\n${lines.join("\n")}\n`;
}

const fastest = defineCoding({
  id: "lab-fastest-endpoints",
  title: "Fastest Stable Endpoints",
  difficulty: 3,
  topics: ["hashing", "sorting"],
  tags: ["logging", "backend", "web-performance", "hashing", "sorting"],
  statement: `
A capacity report highlights the API endpoints with the **best average latency**. You get \`n\` access-log
entries, each an endpoint path and a latency in milliseconds.

Only endpoints with **at least \`m\` requests** count. Rank them by **exact average latency, lowest first**,
breaking ties by path in ascending ASCII order, and print the first \`k\` (or all of them if there are fewer).
If no endpoint counts, print \`NONE\`.
`,
  inputFormat: `
The first line contains three integers \`n k m\`.
Each of the next \`n\` lines contains an endpoint path (no spaces) and an integer latency.
`,
  outputFormat: "Print the selected paths on one line separated by spaces, or `NONE`.",
  constraints: ["1 ≤ n ≤ 10^5, 1 ≤ k ≤ n, 1 ≤ m ≤ n", "1 ≤ latency ≤ 10^4", "Paths start with `/` and use `a–z`, `0–9` and `/`"],
  examples: [
    {
      input: "7 2 2\n/login 120\n/feed 300\n/login 80\n/feed 100\n/search 5\n/login 100\n/feed 200",
      output: "/login /feed",
      explanation: "/login averages 100 ms and /feed 200 ms; /search has a single request (< m = 2).",
    },
    { input: "5 3 1\n/b 10\n/a 5\n/a 15\n/c 3\n/c 4", output: "/c /a /b", explanation: "/c averages 3.5 ms; /a and /b tie at 10 ms, so the path decides." },
  ],
  starterCode: NONE,
  optimal: { time: "O(n log n)", space: "O(e)", approach: "Aggregate count and total per path (e distinct paths), filter by m, sort by exact average (cross-multiplied) then path: O(n + e log e)." },
  followUps: ["How would you keep this ranking up to date as new log lines stream in?"],
  hints: ["Re-read the eligibility rule, then look at how two averages that differ by less than 1 ms compare."],
  timeLimitMs: 3000,
  reference: fastestReference,
  generate: fastestGenerate,
  edgeCases: ["2 1 3\n/x 5\n/y 6\n", "1 5 1\n/only 42\n", "4 2 1\n/a/b 7\n/a 7\n/ab 7\n/a0 7\n", "3 1 1\n/x 10\n/x 11\n/y 10\n", "6 2 2\n/p 1\n/q 3\n/p 2\n/q 1\n/r 10000\n/r 1\n"],
  randomSizes: [8, 50, 2000, 20000],
  large: [
    40000,
    (rng) => {
      // many endpoints whose averages differ by fractions of a millisecond
      const n = 40000;
      const pool = endpointPool(rng, 2000);
      const lines = Array.from({ length: n }, () => `${pick(rng, pool)} ${randInt(rng, 9998, 10000)}`);
      return `${n} 50 10\n${lines.join("\n")}\n`;
    },
  ],
});

const LABS_PROBLEMS: CodingProblem[] = [batteryDrop, nesting, longestVisit, logPacking, coldWindows, fastest];
const BY_ID = new Map(LABS_PROBLEMS.map((p) => [p.id, p]));

/** A labs-only problem by id (never an interview bank problem). */
export function labsProblem(id: string): CodingProblem | undefined {
  return BY_ID.get(id);
}

/** Every labs-only problem — the only sources debug exercises (curated or generated) are built from. */
export function labsProblems(): CodingProblem[] {
  return [...LABS_PROBLEMS];
}

/**
 * The interview bank problem each labs problem resembles (same technique, different task). A revealed fix is
 * not a drop-in answer for it, but it is close — so the lab locks the fix and the full-test run while that
 * bank problem is open in one of the user's live sessions (formats/debug.ts assertNotInLiveInterview).
 */
const BANK_COUSINS: Record<string, string> = {
  "lab-steepest-battery-drop": "code-best-single-trade",
  "lab-snippet-nesting-depth": "code-balanced-brackets",
  "lab-longest-visit": "code-merge-user-sessions",
  "lab-log-line-packing": "code-run-length-compression",
  "lab-cold-storage-windows": "code-sensor-window-alerts",
  "lab-fastest-endpoints": "code-top-k-endpoints",
};

export function bankCousinOf(labsId: string): string | null {
  return BANK_COUSINS[labsId] ?? null;
}
