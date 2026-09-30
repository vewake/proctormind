import { defineCoding, Heap, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const r = t.int();
  const c = t.int();
  const cost = new Int8Array(r * c); // 0 = blocked
  for (let i = 0; i < r; i++) {
    const row = t.str();
    for (let j = 0; j < c; j++) cost[i * c + j] = row[j] === "#" ? 0 : row.charCodeAt(j) - 48;
  }
  const dist = new Float64Array(r * c).fill(Infinity);
  dist[0] = 0;
  const heap = new Heap<[number, number]>((a, b) => a[0] < b[0]);
  heap.push([0, 0]);
  const target = r * c - 1;
  while (heap.size > 0) {
    const [d, v] = heap.pop() as [number, number];
    if (d > dist[v]) continue;
    if (v === target) return String(d);
    const i = Math.floor(v / c);
    const j = v - i * c;
    const nbrs = [i > 0 ? v - c : -1, i < r - 1 ? v + c : -1, j > 0 ? v - 1 : -1, j < c - 1 ? v + 1 : -1];
    for (const w of nbrs) {
      if (w < 0 || cost[w] === 0) continue;
      const nd = d + cost[w];
      if (nd < dist[w]) {
        dist[w] = nd;
        heap.push([nd, w]);
      }
    }
  }
  return "-1";
}

function gridInput(r: number, c: number, cell: (i: number, j: number) => string): string {
  const rows: string[] = [];
  for (let i = 0; i < r; i++) {
    let row = "";
    for (let j = 0; j < c; j++) row += (i === 0 && j === 0) || (i === r - 1 && j === c - 1) ? cell(i, j).replace("#", "1") : cell(i, j);
    rows.push(row);
  }
  return `${r} ${c}\n${rows.join("\n")}\n`;
}

function randomCity(rng: Rng, r: number, c: number, wall: number, maxCost: number): string {
  return gridInput(r, c, () => (rng() < wall ? "#" : String(randInt(rng, 1, maxCost))));
}

function generate(rng: Rng, n: number): string {
  const side = Math.max(1, Math.round(Math.sqrt(n)));
  const r = Math.min(300, Math.max(1, randInt(rng, Math.ceil(side / 2), side * 2)));
  const c = Math.min(300, Math.max(1, Math.floor(n / r)));
  return randomCity(rng, r, c, rng() * 0.35, rng() < 0.3 ? 2 : 9);
}

/** Serpentine corridors of cheap cells through expensive blocks: long optimal path. */
function serpentine(rng: Rng, side: number): string {
  return gridInput(side, side, (i, j) => {
    if (i % 2 === 0) return String(randInt(rng, 1, 2));
    const gapRight = i % 4 === 1;
    return (gapRight && j === side - 1) || (!gapRight && j === 0) ? "1" : rng() < 0.7 ? "#" : "9";
  });
}

export default defineCoding({
  id: "code-delivery-route",
  title: "Cheapest Delivery Route",
  difficulty: 4,
  topics: ["graphs", "shortest-path", "dijkstra", "heap"],
  tags: ["graphs", "heap", "algorithms", "backend", "mobile"],
  statement: `
A delivery app models a city district as an \`r × c\` grid. Each open cell holds a traffic cost from
\`1\` to \`9\` (minutes to drive through it); \`#\` marks a blocked cell. The courier starts in the
**top-left** cell and must reach the **bottom-right** cell, moving up, down, left or right.

Entering a cell costs its value; the starting cell is free. Print the minimum total cost of a route,
or \`-1\` if the destination cannot be reached.
`,
  inputFormat: `
The first line contains two integers \`r c\`.
Each of the next \`r\` lines contains \`c\` characters, each a digit \`1\`–\`9\` or \`#\`.
`,
  outputFormat: "Print a single integer — the minimum route cost, or `-1`.",
  constraints: ["1 ≤ r, c ≤ 300", "The start and destination cells are never blocked"],
  examples: [
    {
      input: "3 4\n1311\n19#1\n1111",
      output: "5",
      explanation: "Going down the left column and along the bottom row costs 1+1+1+1+1 = 5; the top route costs 7.",
    },
    {
      input: "2 2\n1#\n#1",
      output: "-1",
      explanation: "Both neighbours of the start are blocked.",
    },
    {
      input: "1 1\n7",
      output: "0",
      explanation: "The courier is already at the destination.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(r, c, grid):
    # grid: list of r strings of length c; digits are costs, '#' is blocked
    # Write your solution here
    return -1


def main():
    data = sys.stdin.read().split()
    r, c = int(data[0]), int(data[1])
    grid = data[2:2 + r]
    print(solve(r, c, grid))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// grid: array of r strings of length c; digits are costs, '#' is blocked
function solve(r, c, grid) {
  // Write your solution here
  return -1;
}

function main() {
  ${JS_READ_TOKENS}
  const r = nextInt();
  const c = nextInt();
  const grid = [];
  for (let i = 0; i < r; i++) grid.push(next());
  console.log(String(solve(r, c, grid)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// grid: r strings of length c; digits are costs, '#' is blocked
long long solve(int r, int c, const vector<string>& grid) {
    // Write your solution here
    return -1;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int r, c;
    cin >> r >> c;
    vector<string> grid(r);
    for (auto& row : grid) cin >> row;
    cout << solve(r, c, grid) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // grid: r strings of length c; digits are costs, '#' is blocked
    static long solve(int r, int c, String[] grid) {
        // Write your solution here
        return -1;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int r = in.nextInt();
        int c = in.nextInt();
        String[] grid = new String[r];
        for (int i = 0; i < r; i++) grid[i] = in.next();
        System.out.println(solve(r, c, grid));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n log n)",
    space: "O(n)",
    approach:
      "Dijkstra's algorithm on the n = r·c cells with edge weight = cost of the cell entered: a min-heap of (distance, cell), skipping stale entries. O(n log n). Because weights are small integers (1–9), a bucket queue (Dial's algorithm) brings it to O(n + 9·n) = O(n).",
  },
  followUps: [
    "Why doesn't plain BFS give the right answer here? When would BFS be enough?",
    "Costs are integers from 1 to 9. How could you exploit that to beat O(n log n)?",
    "How would you return the actual route, not just its cost?",
    "At city scale with live traffic updates, what would you change (A* with a heuristic, precomputation, caching)?",
  ],
  hints: [
    "This is a shortest-path problem with positive, unequal weights: every cell is a node, moving into a cell costs its digit.",
    "Dijkstra: always expand the unvisited cell with the smallest known distance — a min-heap keyed by distance.",
    "Push (distance, cell) pairs and skip popped entries whose distance is larger than the best known one.",
  ],
  timeLimitMs: 4000,
  reference,
  generate,
  edgeCases: ["1 2\n19\n", "2 1\n5\n3\n","3 3\n1#1\n1#1\n111\n", "3 3\n199\n9#9\n991\n", "2 5\n1####\n11111\n"],
  randomSizes: [8, 60, 2500, 20000],
  large: [(rng) => randomCity(rng, 300, 300, 0.2, 9), (rng) => serpentine(rng, 300)],
  scaling: {
    sizes: [5625, 11025, 22500, 45000, 90000],
    generate: (rng, n) => {
      const side = Math.round(Math.sqrt(n));
      return randomCity(rng, side, side, 0.15, 9);
    },
  },
});
