import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const r = t.int();
  const c = t.int();
  const grid = new Uint8Array(r * c);
  for (let i = 0; i < r; i++) {
    const row = t.str();
    for (let j = 0; j < c; j++) if (row[j] === "#") grid[i * c + j] = 1;
  }
  const seen = new Uint8Array(r * c);
  const queue = new Int32Array(r * c);
  let clusters = 0;
  let largest = 0;
  for (let s = 0; s < r * c; s++) {
    if (!grid[s] || seen[s]) continue;
    clusters++;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    seen[s] = 1;
    while (head < tail) {
      const v = queue[head++];
      const i = Math.floor(v / c);
      const j = v - i * c;
      const neighbours = [i > 0 ? v - c : -1, i < r - 1 ? v + c : -1, j > 0 ? v - 1 : -1, j < c - 1 ? v + 1 : -1];
      for (const w of neighbours) {
        if (w >= 0 && grid[w] && !seen[w]) {
          seen[w] = 1;
          queue[tail++] = w;
        }
      }
    }
    if (tail > largest) largest = tail;
  }
  return `${clusters} ${largest}`;
}

function gridInput(r: number, c: number, cell: (i: number, j: number) => boolean): string {
  const rows: string[] = [];
  for (let i = 0; i < r; i++) {
    let row = "";
    for (let j = 0; j < c; j++) row += cell(i, j) ? "#" : ".";
    rows.push(row);
  }
  return `${r} ${c}\n${rows.join("\n")}\n`;
}

function generate(rng: Rng, n: number): string {
  const side = Math.max(1, Math.round(Math.sqrt(n)));
  const r = Math.min(500, Math.max(1, randInt(rng, Math.ceil(side / 2), side * 2)));
  const c = Math.min(500, Math.max(1, Math.floor(n / r)));
  const density = 0.25 + rng() * 0.5;
  return gridInput(r, c, () => rng() < density);
}

export default defineCoding({
  id: "code-server-clusters",
  title: "Count Server Clusters",
  difficulty: 2,
  topics: ["graphs", "bfs", "dfs", "grid"],
  tags: ["graphs", "queue", "recursion", "algorithms", "cloud", "systems"],
  statement: `
A data-centre floor plan is an \`r × c\` grid. \`#\` marks a server rack and \`.\` marks empty floor.
Racks that are **horizontally or vertically adjacent** are cabled together, and cabling is transitive,
so racks form **clusters** (diagonal neighbours are not connected).

Report how many clusters there are and how many racks the largest cluster contains.
`,
  inputFormat: `
The first line contains two integers \`r c\`.
Each of the next \`r\` lines contains a string of length \`c\` made of \`#\` and \`.\`.
`,
  outputFormat: "Print two integers: the number of clusters and the size of the largest cluster (`0 0` if there are no racks).",
  constraints: ["1 ≤ r, c ≤ 500", "A single cluster can contain every cell — beware of deep recursion"],
  examples: [
    {
      input: "4 5\n##..#\n#...#\n..#..\n.###.",
      output: "3 4",
      explanation: "Clusters of sizes 3 (top-left), 2 (right edge) and 4 (bottom T-shape).",
    },
    {
      input: "3 3\n#.#\n.#.\n#.#",
      output: "5 1",
      explanation: "Diagonal racks are not cabled, so every rack is its own cluster.",
    },
    {
      input: "2 3\n...\n...",
      output: "0 0",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(r, c, grid):
    # grid: list of r strings of length c
    # Write your solution here
    return 0, 0


def main():
    data = sys.stdin.read().split()
    r, c = int(data[0]), int(data[1])
    grid = data[2:2 + r]
    clusters, largest = solve(r, c, grid)
    print(clusters, largest)


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// grid: array of r strings of length c; return [clusters, largest]
function solve(r, c, grid) {
  // Write your solution here
  return [0, 0];
}

function main() {
  ${JS_READ_TOKENS}
  const r = nextInt();
  const c = nextInt();
  const grid = [];
  for (let i = 0; i < r; i++) grid.push(next());
  const [clusters, largest] = solve(r, c, grid);
  console.log(clusters + " " + largest);
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// return {clusters, largest}
pair<int, int> solve(int r, int c, const vector<string>& grid) {
    // Write your solution here
    return {0, 0};
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int r, c;
    cin >> r >> c;
    vector<string> grid(r);
    for (auto& row : grid) cin >> row;
    auto [clusters, largest] = solve(r, c, grid);
    cout << clusters << " " << largest << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // return {clusters, largest}
    static int[] solve(int r, int c, String[] grid) {
        // Write your solution here
        return new int[] {0, 0};
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int r = in.nextInt();
        int c = in.nextInt();
        String[] grid = new String[r];
        for (int i = 0; i < r; i++) grid[i] = in.next();
        int[] res = solve(r, c, grid);
        System.out.println(res[0] + " " + res[1]);
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n)",
    approach:
      "Flood fill over the n = r·c cells: for every unvisited rack start an iterative BFS/DFS (explicit queue or stack), mark cells visited, and count the cells reached. Each cell is visited once. Union–find also works in near-linear time.",
  },
  followUps: [
    "A 500×500 floor full of racks is one cluster of 250,000 cells. What happens with a recursive DFS in Python or Java, and how did you avoid it?",
    "How would union–find compare, and when is it the better choice (for example, racks being added one by one)?",
    "What changes if diagonal neighbours were also cabled?",
    "The floor plan is too large for memory and arrives row by row. How could you still count clusters?",
  ],
  hints: [
    "Treat racks as graph nodes with edges to their 4 neighbours; you are counting connected components.",
    "Start a traversal from every rack you haven't visited yet, and count the cells it reaches.",
    "Use an explicit queue or stack instead of recursion — one component can have 250,000 cells.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1 1\n#\n", "1 1\n.\n", "1 6\n#.##.#\n", "4 1\n#\n#\n.\n#\n"],
  randomSizes: [4, 8, 400, 10000],
  large: [
    () => gridInput(500, 500, () => true),
    (rng) => gridInput(500, 500, () => rng() < 0.58),
    () => gridInput(500, 500, (i, j) => i % 2 === 0 || (i % 4 === 1 ? j === 499 : j === 0)),
  ],
  scaling: {
    sizes: [15625, 31250, 62500, 125000, 250000],
    generate: (rng, n) => {
      const side = Math.round(Math.sqrt(n));
      return gridInput(side, side, () => rng() < 0.6);
    },
  },
});
