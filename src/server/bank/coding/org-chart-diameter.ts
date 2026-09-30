import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, shuffled, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const head = new Int32Array(n + 1).fill(-1);
  const next = new Int32Array(2 * n);
  const to = new Int32Array(2 * n);
  let e = 0;
  const addEdge = (a: number, b: number) => {
    to[e] = b;
    next[e] = head[a];
    head[a] = e++;
  };
  for (let v = 2; v <= n; v++) {
    const p = t.int();
    addEdge(v, p);
    addEdge(p, v);
  }
  const dist = new Int32Array(n + 1);
  const queue = new Int32Array(n);
  const bfs = (src: number): number => {
    dist.fill(-1);
    dist[src] = 0;
    let h = 0;
    let tail = 0;
    queue[tail++] = src;
    let far = src;
    while (h < tail) {
      const v = queue[h++];
      if (dist[v] > dist[far]) far = v;
      for (let i = head[v]; i !== -1; i = next[i]) {
        const w = to[i];
        if (dist[w] === -1) {
          dist[w] = dist[v] + 1;
          queue[tail++] = w;
        }
      }
    }
    return far;
  };
  const u = bfs(1);
  const w = bfs(u);
  return String(dist[w]);
}

/** Random tree rooted at employee 1; `chain` in [0,1] biases towards deep, path-like trees. */
function treeInput(rng: Rng, n: number, chain: number): string {
  const labels = [1, ...shuffled(rng, Array.from({ length: n - 1 }, (_, i) => i + 2))];
  const parent = new Array<number>(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    const pIdx = rng() < chain ? i - 1 : randInt(rng, Math.max(0, i - 1 - randInt(rng, 0, i)), i - 1);
    parent[labels[i]] = labels[pIdx];
  }
  const ps: number[] = [];
  for (let v = 2; v <= n; v++) ps.push(parent[v]);
  return `${n}\n${ps.join(" ")}\n`;
}

function generate(rng: Rng, n: number): string {
  return treeInput(rng, n, pickChain(rng));
}

function pickChain(rng: Rng): number {
  const r = rng();
  return r < 0.3 ? 0 : r < 0.6 ? 0.5 : r < 0.9 ? 0.9 : 1;
}

export default defineCoding({
  id: "code-org-chart-diameter",
  title: "Longest Communication Chain",
  difficulty: 3,
  topics: ["trees", "bfs", "dfs"],
  tags: ["trees", "graphs", "recursion", "algorithms", "data-structures"],
  statement: `
A company's reporting structure is a tree. Employee \`1\` is the CEO; every other employee \`i\` has
exactly one manager \`p_i\`. A message can only travel along manager–report links, one link per hop.

The communication team wants to know the **worst case**: over all pairs of employees, the largest
number of hops on the path between them (the **diameter** of the tree).

Note that employee numbers are arbitrary — a manager's number can be larger than their report's.
`,
  inputFormat: `
The first line contains an integer \`n\` — the number of employees.
The second line contains \`n − 1\` integers \`p_2 p_3 … p_n\` — the manager of employees \`2…n\`
(the line is empty when \`n = 1\`).
`,
  outputFormat: "Print a single integer — the diameter in hops.",
  constraints: ["1 ≤ n ≤ 2·10^5", "The input always describes a valid tree rooted at employee 1", "The tree can be a single chain of depth n − 1"],
  examples: [
    {
      input: "6\n1 1 2 2 3",
      output: "4",
      explanation: "The path 4 → 2 → 1 → 3 → 6 has 4 hops; no pair is further apart.",
    },
    {
      input: "4\n1 1 1",
      output: "2",
      explanation: "Everyone reports to the CEO, so any two reports are 2 hops apart.",
    },
    {
      input: "5\n3 1 5 3",
      output: "3",
      explanation:
        "3 reports to 1; 2 and 5 report to 3; 4 reports to 5. The longest paths, such as 2 → 3 → 5 → 4, have 3 hops.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, parent):
    # parent[i] is the manager of employee i for i in 2..n (parent[0] and parent[1] are unused)
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    parent = [0, 0] + [int(x) for x in data[1:n]]
    print(solve(n, parent))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// parent[i] is the manager of employee i for i in 2..n (parent[0] and parent[1] are unused)
function solve(n, parent) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const parent = [0, 0];
  for (let i = 2; i <= n; i++) parent.push(nextInt());
  console.log(String(solve(n, parent)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// parent[i] is the manager of employee i for i in 2..n (parent[0] and parent[1] are unused)
int solve(int n, const vector<int>& parent) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    cin >> n;
    vector<int> parent(n + 1, 0);
    for (int i = 2; i <= n; i++) cin >> parent[i];
    cout << solve(n, parent) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // parent[i] is the manager of employee i for i in 2..n (parent[0] and parent[1] are unused)
    static int solve(int n, int[] parent) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int[] parent = new int[n + 1];
        for (int i = 2; i <= n; i++) parent[i] = in.nextInt();
        System.out.println(solve(n, parent));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n)",
    approach:
      "Build an undirected adjacency list from the parent array. BFS from any node (e.g. the CEO) to find the farthest node u; BFS again from u — the largest distance found is the diameter. Alternatively one post-order pass computing the two deepest child heights per node. Iterative traversal avoids stack overflow on chains.",
  },
  followUps: [
    "If you used recursive DFS, what happens on a chain of 200,000 employees in Python or Java, and how do you fix it?",
    "Why does “BFS from any node, then BFS from the farthest node found” always give the diameter?",
    "How would you also print the two employees at the ends of the longest chain?",
    "How would you answer many queries of the form “how many hops between u and v?” efficiently?",
  ],
  hints: [
    "Turn the parent array into an undirected adjacency list first.",
    "The farthest node from any starting node is always one endpoint of some longest path.",
    "Use an explicit queue (BFS) or stack — the tree may be a single chain of depth n − 1.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1\n", "2\n1\n", "3\n3 1\n", "7\n1 1 2 2 3 3\n"],
  randomSizes: [8, 40, 1000, 30000],
  large: [(rng) => treeInput(rng, 200000, 1), (rng) => treeInput(rng, 200000, 0), (rng) => treeInput(rng, 200000, 0.9)],
  scaling: {
    sizes: [6250, 12500, 25000, 50000, 100000],
    generate: (rng, n) => treeInput(rng, n, 0.5),
  },
});
