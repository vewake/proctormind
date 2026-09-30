/**
 * Line diff between two code frames (LCS over lines). Marks which lines of `next` are new or changed and
 * how many lines of `prev` disappeared. Large files fall back to a positional comparison.
 */
export interface LineDiff {
  /** per line of `next`: true when added/changed */
  changed: boolean[];
  added: number;
  removed: number;
}

const MAX_CELLS = 400_000;

export function diffLines(prev: string | null, next: string): LineDiff {
  const b = next.split("\n");
  if (prev == null) return { changed: b.map(() => false), added: 0, removed: 0 };
  const a = prev.split("\n");
  if (a.length * b.length > MAX_CELLS) {
    const changed = b.map((line, i) => a[i] !== line);
    const added = changed.filter(Boolean).length;
    return { changed, added, removed: Math.max(0, a.length - b.length) };
  }
  // LCS table (lengths of the common suffixes)
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const changed = b.map(() => true);
  let i = 0;
  let j = 0;
  let kept = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      changed[j] = false;
      kept++;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return { changed, added: m - kept, removed: n - kept };
}
