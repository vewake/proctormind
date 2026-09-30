import "server-only";

/**
 * Line diffs for the debugging and code-review formats: the review diff shown to the candidate is computed
 * here from before/after sources (never hand-written, so hunk headers and line numbers are always right),
 * and so is the "buggy → fixed" diff revealed after a debug task.
 */

type Op = { type: "context" | "add" | "del"; text: string };

function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** LCS line diff (inputs here are at most a few hundred lines). */
function diffOps(a: string[], b: string[]): Op[] {
  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i..] and b[j..]
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "context", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: "del", text: a[i++] });
    } else {
      ops.push({ type: "add", text: b[j++] });
    }
  }
  while (i < n) ops.push({ type: "del", text: a[i++] });
  while (j < m) ops.push({ type: "add", text: b[j++] });
  return ops;
}

/** Number of lines that differ between two programs (added + removed, a changed line counts once). */
export function changedLineCount(before: string, after: string): number {
  const ops = diffOps(splitLines(before), splitLines(after));
  const adds = ops.filter((o) => o.type === "add").length;
  const dels = ops.filter((o) => o.type === "del").length;
  return Math.max(adds, dels);
}

/** Unified diff of one file with `context` lines around each change ("" when identical). */
export function unifiedDiff(before: string, after: string, path: string, context = 3): string {
  const ops = diffOps(splitLines(before), splitLines(after));
  if (!ops.some((o) => o.type !== "context")) return "";

  // number every op in both files
  const numbered = [] as { op: Op; oldNo: number; newNo: number }[];
  let o = 1;
  let nn = 1;
  for (const op of ops) {
    numbered.push({ op, oldNo: o, newNo: nn });
    if (op.type !== "add") o++;
    if (op.type !== "del") nn++;
  }

  // group changes into hunks with surrounding context
  const changeIdx = numbered.map((x, i) => (x.op.type === "context" ? -1 : i)).filter((i) => i >= 0);
  const ranges: [number, number][] = [];
  for (const i of changeIdx) {
    const lo = Math.max(0, i - context);
    const hi = Math.min(numbered.length - 1, i + context);
    const last = ranges[ranges.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else ranges.push([lo, hi]);
  }

  const out = [`--- a/${path}`, `+++ b/${path}`];
  for (const [lo, hi] of ranges) {
    const slice = numbered.slice(lo, hi + 1);
    const oldStart = slice.find((x) => x.op.type !== "add")?.oldNo ?? slice[0].oldNo;
    const newStart = slice.find((x) => x.op.type !== "del")?.newNo ?? slice[0].newNo;
    const oldCount = slice.filter((x) => x.op.type !== "add").length;
    const newCount = slice.filter((x) => x.op.type !== "del").length;
    out.push(`@@ -${oldCount === 0 ? oldStart - 1 : oldStart},${oldCount} +${newCount === 0 ? newStart - 1 : newStart},${newCount} @@`);
    for (const x of slice) out.push(`${x.op.type === "add" ? "+" : x.op.type === "del" ? "-" : " "}${x.op.text}`);
  }
  return `${out.join("\n")}\n`;
}

/** New-file line numbers that are visible in a unified diff (added or context lines). */
export function visibleNewLines(diff: string): Set<number> {
  const seen = new Set<number>();
  let newNo = 0;
  let inHunk = false;
  for (const raw of diff.split("\n")) {
    const m = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (m) {
      newNo = Number(m[1]);
      inHunk = true;
      continue;
    }
    if (!inHunk || raw.startsWith("---") || raw.startsWith("+++")) continue;
    if (raw.startsWith("+") || raw.startsWith(" ")) seen.add(newNo++);
  }
  return seen;
}

/** 1-based line of the first line of `source` containing `anchor` (trimmed), or null. */
export function findAnchorLine(source: string, anchor: string): number | null {
  const needle = anchor.trim();
  if (!needle) return null;
  const lines = splitLines(source);
  for (let i = 0; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1;
  // tolerate whitespace differences
  const squash = (s: string) => s.replace(/\s+/g, " ").trim();
  const sq = squash(needle);
  for (let i = 0; i < lines.length; i++) if (squash(lines[i]).includes(sq)) return i + 1;
  return null;
}
