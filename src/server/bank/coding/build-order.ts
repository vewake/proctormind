import { defineCoding, Heap, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, randomPermutation, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const m = t.int();
  const adj: number[][] = Array.from({ length: n + 1 }, () => []);
  const indeg = new Int32Array(n + 1);
  for (let i = 0; i < m; i++) {
    const a = t.int();
    const b = t.int();
    adj[a].push(b);
    indeg[b]++;
  }
  const heap = new Heap<number>((x, y) => x < y);
  for (let v = 1; v <= n; v++) if (indeg[v] === 0) heap.push(v);
  const order: number[] = [];
  while (heap.size > 0) {
    const v = heap.pop() as number;
    order.push(v);
    for (const w of adj[v]) if (--indeg[w] === 0) heap.push(w);
  }
  return order.length === n ? order.join(" ") : "-1";
}

function dagInput(rng: Rng, n: number, m: number, cycle: boolean): string {
  const rank = randomPermutation(rng, n); // rank[i] = topological position of node i+1
  const byRank = new Array<number>(n + 1);
  for (let i = 0; i < n; i++) byRank[rank[i]] = i + 1;
  const edges: string[] = [];
  if (n >= 2) {
    for (let i = 0; i < m; i++) {
      let x = randInt(rng, 1, n);
      let y = randInt(rng, 1, n);
      if (x === y) y = x === n ? 1 : x + 1;
      if (x > y) [x, y] = [y, x];
      edges.push(`${byRank[x]} ${byRank[y]}`);
    }
    if (cycle) {
      // add a back edge along an existing forward path to close a cycle
      const x = randInt(rng, 1, n - 1);
      const y = randInt(rng, x + 1, n);
      edges.push(`${byRank[x]} ${byRank[y]}`, `${byRank[y]} ${byRank[x]}`);
    }
  }
  return `${n} ${edges.length}\n${edges.join("\n")}${edges.length ? "\n" : ""}`;
}

function generate(rng: Rng, n: number): string {
  const m = randInt(rng, 0, n <= 8 ? 2 * n : Math.min(200000, 2 * n));
  return dagInput(rng, n, m, rng() < 0.25);
}

export default defineCoding({
  id: "code-build-order",
  title: "Deterministic Build Order",
  difficulty: 3,
  topics: ["graphs", "topological-sort", "heap"],
  tags: ["graphs", "heap", "algorithms", "ci-cd", "devops", "sorting"],
  statement: `
A monorepo has \`n\` packages numbered \`1…n\`. The CI system knows \`m\` dependency rules \`a b\`, each
meaning *package \`a\` must be built before package \`b\`*. The build runs one package at a time.

To make builds reproducible, CI always picks the **smallest-numbered package whose dependencies are
all built** — which yields the lexicographically smallest valid build order. Print that order.

If the rules contain a cycle, no valid order exists: print \`-1\`.
`,
  inputFormat: `
The first line contains two integers \`n m\`.
Each of the next \`m\` lines contains two integers \`a b\`.
`,
  outputFormat: "Print the build order as `n` space-separated package numbers, or `-1` if there is a cycle.",
  constraints: ["1 ≤ n ≤ 10^5, 0 ≤ m ≤ 2·10^5", "1 ≤ a, b ≤ n, a ≠ b", "The same rule may appear more than once"],
  examples: [
    {
      input: "4 3\n3 1\n4 1\n2 4",
      output: "2 3 4 1",
      explanation: "Initially 2 and 3 are ready; 2 goes first, which makes 4 ready. Then 3, then 4, and finally 1.",
    },
    {
      input: "3 3\n1 2\n2 3\n3 1",
      output: "-1",
      explanation: "1 → 2 → 3 → 1 is a cycle.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, edges):
    # edges: list of (a, b) meaning a must be built before b
    # return the build order as a list, or None if there is a cycle
    # Write your solution here
    return None


def main():
    data = sys.stdin.read().split()
    n, m = int(data[0]), int(data[1])
    edges = [(int(data[2 + 2 * i]), int(data[3 + 2 * i])) for i in range(m)]
    order = solve(n, edges)
    print(" ".join(map(str, order)) if order is not None else -1)


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// edges: array of [a, b] meaning a must be built before b
// return the build order as an array, or null if there is a cycle
function solve(n, edges) {
  // Write your solution here
  return null;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const m = nextInt();
  const edges = [];
  for (let i = 0; i < m; i++) edges.push([nextInt(), nextInt()]);
  const order = solve(n, edges);
  console.log(order === null ? "-1" : order.join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// edges: (a, b) meaning a must be built before b
// return the build order, or an empty vector if there is a cycle
vector<int> solve(int n, const vector<pair<int, int>>& edges) {
    // Write your solution here
    return {};
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, m;
    cin >> n >> m;
    vector<pair<int, int>> edges(m);
    for (auto& e : edges) cin >> e.first >> e.second;
    vector<int> order = solve(n, edges);
    if (order.empty()) {
        cout << -1 << "\n";
        return 0;
    }
    for (size_t i = 0; i < order.size(); i++) cout << (i ? " " : "") << order[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // from[i] must be built before to[i]; return the build order, or null if there is a cycle
    static int[] solve(int n, int[] from, int[] to) {
        // Write your solution here
        return null;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int m = in.nextInt();
        int[] from = new int[m];
        int[] to = new int[m];
        for (int i = 0; i < m; i++) {
            from[i] = in.nextInt();
            to[i] = in.nextInt();
        }
        int[] order = solve(n, from, to);
        if (order == null) {
            System.out.println(-1);
            return;
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < order.length; i++) {
            if (i > 0) sb.append(' ');
            sb.append(order[i]);
        }
        System.out.println(sb);
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n log n)",
    space: "O(n + m)",
    approach:
      "Kahn's algorithm with a min-heap instead of a FIFO queue: compute in-degrees, push all zero-in-degree packages, repeatedly pop the smallest, append it, and decrement its dependents' in-degrees (pushing those that reach 0). If fewer than n packages were output, the remaining ones sit on a cycle. O((n + m) log n).",
  },
  followUps: [
    "How would you report the actual cycle to the developer instead of just -1?",
    "With p build machines working in parallel, how many rounds does the build need at minimum, and how would you schedule it?",
    "A commit touches a single package. How do you find the minimal set of packages that must be rebuilt and tested?",
    "Why does Kahn's algorithm detect cycles? What is true about the packages it never outputs?",
  ],
  hints: [
    "A package is ready when all packages it depends on have been built — track the number of unbuilt dependencies (in-degree).",
    "Kahn's algorithm processes ready packages; to get the smallest order, always take the smallest ready package — a min-heap does that.",
    "If the algorithm stops before outputting all n packages, there is a cycle.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: [
    "1 0\n",
    "5 0\n",
    "2 2\n1 2\n1 2\n",
    "2 2\n1 2\n2 1\n",
    "6 5\n6 5\n5 4\n4 3\n3 2\n2 1\n",
  ],
  randomSizes: [8, 30, 1000, 20000],
  large: [(rng) => dagInput(rng, 100000, 199998, false), (rng) => dagInput(rng, 100000, 199990, true)],
  scaling: {
    sizes: [3125, 6250, 12500, 25000, 50000],
    generate: (rng, n) => dagInput(rng, n, 2 * n, false),
  },
});
