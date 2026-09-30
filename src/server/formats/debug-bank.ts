import "server-only";
import type { BugKind, DebugCodingProblem } from "@/lib/formats";
import type { CodingProblem, Language } from "@/lib/types";
import { labsProblem } from "./debug-problems";

/*
 * Curated "fix the bug" tasks — the offline set. Each takes a verified LABS-ONLY problem (debug-problems.ts —
 * never an interview bank problem, so revealing the fix or probing the hidden tests can't help with anything an
 * interview serves), a correct program and the same program with 1–2 realistic bugs planted. The variant is a
 * normal StoredCodingProblem (tests = the labs problem's tests, starterCode = the buggy program) plus `debug`
 * metadata, so it can run through the existing coding pipeline unchanged. Every fixed program passes all tests
 * and every buggy one passes at least one test and fails at least one hidden test (checked in the sandbox).
 */

interface DebugDef {
  id: string;
  sourceId: string;
  fixed: Partial<Record<Language, string>>;
  buggy: Partial<Record<Language, string>>;
  bugKinds: BugKind[];
  notes: string[];
  hint: string;
}

const PY_MAIN_GUARD = `

if __name__ == "__main__":
    main()
`;

// ───────────────────────────── steepest battery drop: off-by-one ─────────────────────────────

const dropPy = (loop: string) => `import sys


def solve(n, readings):
    best = 0
    highest = readings[0]
    ${loop}
        drop = highest - readings[i]
        if drop > best:
            best = drop
        if readings[i] > highest:
            highest = readings[i]
    return best


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    readings = list(map(int, data[1:1 + n]))
    print(solve(n, readings))
${PY_MAIN_GUARD}`;

const dropJs = (loop: string) => `function solve(n, readings) {
  let best = 0;
  let highest = readings[0];
  ${loop}
    const drop = highest - readings[i];
    if (drop > best) best = drop;
    if (readings[i] > highest) highest = readings[i];
  }
  return best;
}

function main() {
  const data = require("fs").readFileSync(0, "utf8").split(/\\s+/).filter(Boolean);
  let pos = 0;
  const n = Number(data[pos++]);
  const readings = [];
  for (let i = 0; i < n; i++) readings.push(Number(data[pos++]));
  console.log(String(solve(n, readings)));
}

main();
`;

const batteryDrop: DebugDef = {
  id: "dbg-steepest-battery-drop",
  sourceId: "lab-steepest-battery-drop",
  fixed: { python: dropPy("for i in range(1, n):"), javascript: dropJs("for (let i = 1; i < n; i++) {") },
  buggy: { python: dropPy("for i in range(1, n - 1):"), javascript: dropJs("for (let i = 1; i < n - 1; i++) {") },
  bugKinds: ["off-by-one"],
  notes: [
    "The loop stops one reading early (`n - 1` instead of `n`), so a drop that ends at the very last reading is never considered — a crash in the final hour is missed, and with n = 2 nothing is checked at all.",
  ],
  hint: "Trace the loop on the smallest inputs you can think of. Which readings does it actually look at?",
};

// ───────────────────────────── snippet nesting depth: shared mutable default ─────────────────────────────

const depthPy = (signature: string, init: string) => `import sys

PAIRS = {")": "(", "]": "[", "}": "{"}


${signature}${init}
    depth = 0
    for ch in s:
        if ch in "([{":
            stack.append(ch)
            depth = max(depth, len(stack))
        elif not stack or stack.pop() != PAIRS[ch]:
            return -1
    return -1 if stack else depth


def main():
    data = sys.stdin.read().split()
    k = int(data[0])
    snippets = data[1:1 + k]
    print(" ".join(str(depth_of(s)) for s in snippets))
${PY_MAIN_GUARD}`;

const nesting: DebugDef = {
  id: "dbg-snippet-nesting-depth",
  sourceId: "lab-snippet-nesting-depth",
  fixed: { python: depthPy("def depth_of(s):", "\n    stack = []") },
  buggy: { python: depthPy("def depth_of(s, stack=[]):", "") },
  bugKinds: ["mutable-default"],
  notes: [
    "`stack=[]` is evaluated once, when the function is defined, so every call shares the same list. Brackets left open by one snippet leak into the next, which then reports the wrong depth or looks unbalanced. Create a fresh list inside the function.",
  ],
  hint: "The function is called once per snippet. Does each call really start from a clean slate?",
};

// ───────────────────────────── longest visit: wrong comparison + lost maximum ─────────────────────────────

const visitPy = (cond: string, extend: string) => `import sys


def solve(n, sessions):
    sessions.sort()
    visits = 0
    longest = 0
    cur_start, cur_end = sessions[0]
    for start, end in sessions[1:]:
        if ${cond}:
            cur_end = ${extend}
        else:
            visits += 1
            longest = max(longest, cur_end - cur_start)
            cur_start, cur_end = start, end
    visits += 1
    longest = max(longest, cur_end - cur_start)
    return visits, longest


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    sessions = [(int(data[1 + 2 * i]), int(data[2 + 2 * i])) for i in range(n)]
    visits, longest = solve(n, sessions)
    print(visits, longest)
${PY_MAIN_GUARD}`;

const visitJs = (cond: string, extend: string) => `function solve(n, sessions) {
  sessions.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let visits = 0;
  let longest = 0;
  let [curStart, curEnd] = sessions[0];
  for (let i = 1; i < n; i++) {
    const [start, end] = sessions[i];
    if (${cond}) {
      curEnd = ${extend};
    } else {
      visits++;
      longest = Math.max(longest, curEnd - curStart);
      curStart = start;
      curEnd = end;
    }
  }
  visits++;
  longest = Math.max(longest, curEnd - curStart);
  return [visits, longest];
}

function main() {
  const data = require("fs").readFileSync(0, "utf8").split(/\\s+/).filter(Boolean);
  let pos = 0;
  const n = Number(data[pos++]);
  const sessions = [];
  for (let i = 0; i < n; i++) sessions.push([Number(data[pos++]), Number(data[pos++])]);
  const [visits, longest] = solve(n, sessions);
  console.log(visits + " " + longest);
}

main();
`;

const longestVisit: DebugDef = {
  id: "dbg-longest-visit",
  sourceId: "lab-longest-visit",
  fixed: {
    python: visitPy("start <= cur_end", "max(cur_end, end)"),
    javascript: visitJs("start <= curEnd", "Math.max(curEnd, end)"),
  },
  buggy: { python: visitPy("start < cur_end", "end"), javascript: visitJs("start < curEnd", "end") },
  bugKinds: ["wrong-comparison", "missing-edge-case"],
  notes: [
    "`start < cur_end` treats sessions that only touch (one starts exactly when the other ends) as separate visits; the statement says touching sessions merge, so the test must be `<=`.",
    "`cur_end = end` shrinks the visit when a session sits entirely inside the current one (e.g. [1, 10] then [2, 3]). Keep the larger end: `max(cur_end, end)`.",
  ],
  hint: "What happens when one session ends exactly when the next begins — or sits entirely inside another?",
};

// ───────────────────────────── log line packing: lost last run + wrong comparison ─────────────────────────────

const packPy = (flush: string, cmp: string) => `import sys


def pack(s):
    parts = []
    run_char = s[0]
    run_len = 1
    for ch in s[1:]:
        if ch == run_char:
            run_len += 1
        else:
            parts.append(str(run_len) + run_char)
            run_char = ch
            run_len = 1
${flush}    packed = "".join(parts)
    return packed if len(packed) ${cmp} len(s) else s


def main():
    data = sys.stdin.read().split()
    k = int(data[0])
    print("\\n".join(pack(s) for s in data[1:1 + k]))
${PY_MAIN_GUARD}`;

const logPacking: DebugDef = {
  id: "dbg-log-line-packing",
  sourceId: "lab-log-line-packing",
  fixed: { python: packPy("    parts.append(str(run_len) + run_char)\n", "<") },
  buggy: { python: packPy("", "<=") },
  bugKinds: ["missing-edge-case", "wrong-comparison"],
  notes: [
    "A run is only written when a different character arrives, so the last run of every line is never added. Append it once more after the loop.",
    "`<=` ships the packed form even when it is exactly as long as the line; the rule is strictly shorter (`<`).",
  ],
  hint: "Check what happens to the very last run of each line, then re-read the rule for when the packed form ships.",
};

// ───────────────────────────── cold-storage windows (C++): overflow + truncating division ─────────────────────────────

const coldCpp = (sumType: string, cond: string) => `#include <bits/stdc++.h>
using namespace std;

long long solve(int n, int k, long long t, const vector<long long>& readings) {
    ${sumType} sum = 0;
    long long count = 0;
    for (int i = 0; i < n; i++) {
        sum += readings[i];
        if (i >= k) sum -= readings[i - k];
        if (i >= k - 1 && ${cond}) count++;
    }
    return count;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, k;
    long long t;
    cin >> n >> k >> t;
    vector<long long> readings(n);
    for (auto& x : readings) cin >> x;
    cout << solve(n, k, t, readings) << "\\n";
    return 0;
}
`;

const coldPy = `import sys


def solve(n, k, t, readings):
    total = 0
    count = 0
    for i in range(n):
        total += readings[i]
        if i >= k:
            total -= readings[i - k]
        if i >= k - 1 and total < t * k:
            count += 1
    return count


def main():
    data = sys.stdin.read().split()
    n, k, t = int(data[0]), int(data[1]), int(data[2])
    readings = list(map(int, data[3:3 + n]))
    print(solve(n, k, t, readings))
${PY_MAIN_GUARD}`;

const coldWindows: DebugDef = {
  id: "dbg-cold-storage-windows",
  sourceId: "lab-cold-storage-windows",
  fixed: { cpp: coldCpp("long long", "sum < t * k"), python: coldPy },
  buggy: { cpp: coldCpp("int", "sum / k < t") },
  bugKinds: ["integer-overflow", "wrong-operator"],
  notes: [
    "`int sum` overflows: a window of 20 000 readings near 10^6 sums to about 2·10^10, far beyond 2^31 − 1. Use `long long`.",
    "`sum / k < t` uses integer division, which in C++ rounds toward zero: an average of −1.5 becomes −1 and no longer counts as below −1. Compare exactly with `sum < t * k`.",
  ],
  hint: "How big can one window's sum get? And how does C++ round a negative average?",
};

// ───────────────────────────── fastest endpoints: eligibility + integer average ─────────────────────────────

const fastestPy = (cond: string, avg: string, imports: string) => `import sys
${imports}

def solve(k, m, entries):
    stats = {}
    for path, latency in entries:
        count, total = stats.get(path, (0, 0))
        stats[path] = (count + 1, total + latency)
    eligible = [(${avg}, path) for path, (count, total) in stats.items() if ${cond}]
    eligible.sort()
    return [path for _, path in eligible[:k]]


def main():
    data = sys.stdin.read().split()
    n, k, m = int(data[0]), int(data[1]), int(data[2])
    entries = [(data[3 + 2 * i], int(data[4 + 2 * i])) for i in range(n)]
    result = solve(k, m, entries)
    print(" ".join(result) if result else "NONE")
${PY_MAIN_GUARD}`;

const fastest: DebugDef = {
  id: "dbg-fastest-endpoints",
  sourceId: "lab-fastest-endpoints",
  fixed: { python: fastestPy("count >= m", "Fraction(total, count)", "from fractions import Fraction\n") },
  buggy: { python: fastestPy("count > m", "total // count", "") },
  bugKinds: ["wrong-comparison", "wrong-operator"],
  notes: [
    "`count > m` drops endpoints with exactly `m` requests; the rule is at least `m` (`>=`).",
    "`total // count` rounds every average down to a whole number, so 3.5 ms and 3 ms tie and the path name decides wrongly. Compare exact averages (e.g. `Fraction(total, count)`).",
  ],
  hint: "Re-read the eligibility rule, then look at how two averages that differ by less than 1 ms compare.",
};

const DEFS: DebugDef[] = [batteryDrop, nesting, longestVisit, logPacking, fastest, coldWindows];

// ───────────────────────────── build (lazily: tests are computed on first access) ─────────────────────────────

function strip(problem: CodingProblem): Omit<CodingProblem, "scaling"> {
  const { scaling: _s, ...rest } = problem;
  void _s;
  return rest;
}

function build(def: DebugDef): DebugCodingProblem | null {
  const src = labsProblem(def.sourceId);
  if (!src) return null;
  const languages = (["python", "javascript", "cpp", "java"] as Language[]).filter((l) => def.buggy[l]);
  const starterCode = { ...src.starterCode };
  for (const l of languages) starterCode[l] = def.buggy[l] as string;
  return {
    ...strip(src),
    id: def.id,
    starterCode,
    generated: true,
    referencePython: def.fixed.python ?? "",
    hints: [def.hint],
    debug: {
      bugCount: def.bugKinds.length,
      bugKinds: def.bugKinds,
      hint: def.hint,
      languages,
      notes: def.notes,
      fixedCode: def.fixed,
      sourceId: def.sourceId,
    },
    source: "curated",
  };
}

const cache = new Map<string, DebugCodingProblem>();

export const DEBUG_BANK_IDS = DEFS.map((d) => d.id);

export function curatedDebugTask(id: string): DebugCodingProblem | null {
  const hit = cache.get(id);
  if (hit) return hit;
  const def = DEFS.find((d) => d.id === id);
  const built = def ? build(def) : null;
  if (built) cache.set(id, built);
  return built;
}

/** Summary data without touching the (lazily computed) tests. */
export function curatedDebugMeta(): { id: string; sourceId: string; bugCount: number; languages: Language[] }[] {
  return DEFS.map((d) => ({
    id: d.id,
    sourceId: d.sourceId,
    bugCount: d.bugKinds.length,
    languages: (["python", "javascript", "cpp", "java"] as Language[]).filter((l) => d.buggy[l]),
  }));
}

/** A verified correct Python program for a labs problem, when the curated set has one. */
export function curatedPythonReference(sourceId: string): string | null {
  return DEFS.find((d) => d.sourceId === sourceId)?.fixed.python ?? null;
}
