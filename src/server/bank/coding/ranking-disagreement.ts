import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, randomPermutation, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const a = t.ints(n);
  const posB = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) posB[t.int()] = i + 1;
  // count pairs i < j with posB[a_i] > posB[a_j] using a Fenwick tree over positions
  const bit = new Int32Array(n + 1);
  let inversions = 0;
  for (let i = 0; i < n; i++) {
    const p = posB[a[i]];
    let seenLE = 0;
    for (let x = p; x > 0; x -= x & -x) seenLE += bit[x];
    inversions += i - seenLE;
    for (let x = p; x <= n; x += x & -x) bit[x]++;
  }
  return String(inversions);
}

/** b = a with `swaps` random adjacent/near swaps applied (similar rankings), or an independent shuffle. */
function rankingsInput(rng: Rng, n: number, similarity: number): string {
  const a = randomPermutation(rng, n);
  let b: number[];
  if (similarity <= 0) b = randomPermutation(rng, n);
  else {
    b = a.slice();
    const swaps = Math.floor(n * similarity);
    for (let s = 0; s < swaps; s++) {
      const i = randInt(rng, 0, n - 1);
      const j = Math.min(n - 1, i + randInt(rng, 1, 20));
      [b[i], b[j]] = [b[j], b[i]];
    }
  }
  return `${n}\n${a.join(" ")}\n${b.join(" ")}\n`;
}

function generate(rng: Rng, n: number): string {
  const r = rng();
  return rankingsInput(rng, n, r < 0.4 ? 0 : r < 0.8 ? 0.3 : 0.02);
}

export default defineCoding({
  id: "code-ranking-disagreement",
  title: "Ranking Disagreement",
  difficulty: 5,
  topics: ["sorting", "merge-sort", "fenwick-tree", "divide-and-conquer"],
  tags: ["sorting", "recursion", "algorithms", "ml", "search", "data"],
  statement: `
Two recommendation models each rank the same \`n\` items (IDs \`1…n\`, best first). To measure how
differently they behave, an evaluation job counts **discordant pairs**: unordered pairs of items
\`{x, y}\` that model A ranks in one order and model B ranks in the opposite order.

This count is the **Kendall tau distance** between the rankings. Print it.
`,
  inputFormat: `
The first line contains an integer \`n\`.
The second line contains model A's ranking: a permutation of \`1…n\`.
The third line contains model B's ranking: a permutation of \`1…n\`.
`,
  outputFormat: "Print a single integer — the number of discordant pairs.",
  constraints: ["1 ≤ n ≤ 10^5", "The answer can reach n(n−1)/2 ≈ 5·10^9 — use 64-bit integers"],
  examples: [
    {
      input: "4\n1 2 3 4\n2 1 4 3",
      output: "2",
      explanation: "Only {1, 2} and {3, 4} are ordered differently.",
    },
    {
      input: "3\n3 1 2\n2 1 3",
      output: "3",
      explanation: "B lists A's ranking backwards, so all three pairs disagree.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, a, b):
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    a = list(map(int, data[1:1 + n]))
    b = list(map(int, data[1 + n:1 + 2 * n]))
    print(solve(n, a, b))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(n, a, b) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const a = [];
  for (let i = 0; i < n; i++) a.push(nextInt());
  const b = [];
  for (let i = 0; i < n; i++) b.push(nextInt());
  console.log(String(solve(n, a, b)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

long long solve(int n, const vector<int>& a, const vector<int>& b) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    cin >> n;
    vector<int> a(n), b(n);
    for (auto& x : a) cin >> x;
    for (auto& x : b) cin >> x;
    cout << solve(n, a, b) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static long solve(int n, int[] a, int[] b) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int[] a = new int[n];
        int[] b = new int[n];
        for (int i = 0; i < n; i++) a[i] = in.nextInt();
        for (int i = 0; i < n; i++) b[i] = in.nextInt();
        System.out.println(solve(n, a, b));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n log n)",
    space: "O(n)",
    approach:
      "Relabel: c_i = position of a_i in B. A pair is discordant exactly when it forms an inversion in c, so count inversions with merge sort (count cross-inversions while merging) or a Fenwick tree over positions. O(n log n); the naive pair check is O(n²).",
  },
  followUps: [
    "How does this count relate to Kendall's tau correlation coefficient, and how would you normalise it?",
    "Walk me through how merge sort counts the inversions that cross the two halves in linear time.",
    "Merge sort versus a Fenwick tree for this: what are the trade-offs?",
    "Real systems compare top-k lists that don't contain the same items. How would you adapt the metric?",
  ],
  hints: [
    "Replace every item in A's ranking by its position in B's ranking. What does a discordant pair look like in that sequence?",
    "Discordant pairs become inversions: i < j with c_i > c_j. Counting them naively is O(n²).",
    "Merge sort can count inversions: while merging, when you take an element from the right half, it is smaller than every remaining element of the left half.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1\n1\n1\n", "2\n1 2\n1 2\n", "2\n1 2\n2 1\n", "5\n5 4 3 2 1\n1 2 3 4 5\n"],
  randomSizes: [8, 60, 2000, 20000],
  large: [
    () => {
      const n = 100000;
      const a = Array.from({ length: n }, (_, i) => i + 1);
      return `${n}\n${a.join(" ")}\n${a.slice().reverse().join(" ")}\n`;
    },
    (rng) => rankingsInput(rng, 100000, 0),
  ],
  scaling: {
    sizes: [3125, 6250, 12500, 25000, 50000],
    generate: (rng, n) => rankingsInput(rng, n, 0),
  },
});
