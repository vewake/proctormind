import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const rounds = t.int();
  const xs = new Array<number>(n);
  const ys = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    xs[i] = t.int();
    ys[i] = t.int();
  }
  const cx = xs.slice(0, k);
  const cy = ys.slice(0, k);
  let labels: Int32Array | null = null;
  for (let r = 0; r < rounds; r++) {
    const next = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = (xs[i] - cx[0]) ** 2 + (ys[i] - cy[0]) ** 2;
      for (let j = 1; j < k; j++) {
        const d = (xs[i] - cx[j]) ** 2 + (ys[i] - cy[j]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      next[i] = best;
    }
    if (labels && labels.every((l, i) => l === next[i])) break;
    labels = next;
    const sx = new Array<number>(k).fill(0);
    const sy = new Array<number>(k).fill(0);
    const cnt = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i++) {
      sx[labels[i]] += xs[i];
      sy[labels[i]] += ys[i];
      cnt[labels[i]]++;
    }
    for (let j = 0; j < k; j++) {
      if (cnt[j] > 0) {
        cx[j] = Math.floor(sx[j] / cnt[j]);
        cy[j] = Math.floor(sy[j] / cnt[j]);
      }
    }
  }
  return Array.from(labels ?? []).join(" ");
}

/** Points around a few random centres (small n: a tiny grid, so ties and empty clusters are common). */
function points(rng: Rng, n: number, span: number, centres: number, spread: number): string[] {
  const cs = Array.from({ length: centres }, () => [randInt(rng, 0, span), randInt(rng, 0, span)]);
  return Array.from({ length: n }, () => {
    const [x, y] = cs[randInt(rng, 0, centres - 1)];
    const px = Math.min(span, Math.max(0, x + randInt(rng, -spread, spread)));
    const py = Math.min(span, Math.max(0, y + randInt(rng, -spread, spread)));
    return `${px} ${py}`;
  });
}

function generate(rng: Rng, n: number): string {
  const small = n <= 8;
  const k = randInt(rng, 1, Math.min(n, small ? 3 : 8));
  const rounds = randInt(rng, 1, small ? 4 : 30);
  const span = small ? 6 : rng() < 0.5 ? 60 : 10000;
  const pts = points(rng, n, span, randInt(rng, 1, small ? 3 : 10), Math.max(1, Math.floor(span / 8)));
  return `${n} ${k} ${rounds}\n${pts.join("\n")}\n`;
}

export default defineCoding({
  id: "code-grid-kmeans",
  title: "Grid K-Means",
  difficulty: 3,
  topics: ["simulation", "clustering", "math"],
  tags: ["ml", "math", "arrays", "data"],
  statement: `
Your team places \`k\` pickup lockers for \`n\` delivery addresses on a city grid, using a version of **k-means**
clustering whose centres always stay on the grid. Addresses are points \`(x_i, y_i)\` with integer coordinates,
numbered \`1\` to \`n\`; clusters are numbered \`0\` to \`k − 1\`.

The **initial centre** of cluster \`j\` is address \`j + 1\` (the first \`k\` addresses). Then repeat at most \`T\` rounds:

1. **Assign** every address to the cluster whose centre is closest by squared Euclidean distance
   \`(x − cx)² + (y − cy)²\`. If several centres are equally close, pick the smallest cluster number.
2. If this is not the first round and **no address changed its cluster** compared with the previous round, stop.
3. **Move** every centre to the mean of its addresses, rounded **down** in each coordinate:
   \`cx = ⌊(sum of x) / count⌋\`, \`cy = ⌊(sum of y) / count⌋\`. A cluster with no addresses keeps its centre.

After stopping (or after the assignment of round \`T\`), print each address's cluster.
`,
  inputFormat: `
The first line contains three integers \`n\`, \`k\` and \`T\`.
Each of the next \`n\` lines contains two integers \`x_i\` and \`y_i\`.
`,
  outputFormat: "Print `n` integers separated by spaces: the final cluster of each address, in input order.",
  constraints: ["1 ≤ k ≤ min(n, 8)", "1 ≤ n ≤ 3000", "1 ≤ T ≤ 30", "0 ≤ x_i, y_i ≤ 10^4"],
  examples: [
    {
      input: "6 2 10\n0 0\n10 10\n1 0\n0 1\n9 10\n10 9",
      output: "0 1 0 0 1 1",
      explanation:
        "Round 1 assigns the three points near (0, 0) to cluster 0 and the rest to cluster 1. The centres move to (0, 0) and ⌊29/3⌋ = (9, 9). Round 2 assigns the same way, so the process stops.",
    },
    {
      input: "5 2 5\n0 0\n2 0\n3 0\n9 0\n10 0",
      output: "0 0 0 1 1",
      explanation:
        "Round 1: only (0, 0) is closer to centre (0, 0), so cluster 1 gets four points and moves to (6, 0). Round 2: (3, 0) is at distance 9 from both centres (0, 0) and (6, 0) — the tie goes to cluster 0. The centres become (1, 0) and (9, 0), and round 3 changes nothing.",
    },
    {
      input: "5 2 1\n0 0\n2 0\n3 0\n9 0\n10 0",
      output: "0 1 1 1 1",
      explanation: "With T = 1 only the first assignment happens.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, k, t, xs, ys):
    # return the final cluster of every address
    # Write your solution here
    return [0] * n


def main():
    data = sys.stdin.read().split()
    n, k, t = int(data[0]), int(data[1]), int(data[2])
    xs = [int(v) for v in data[3:3 + 2 * n:2]]
    ys = [int(v) for v in data[4:4 + 2 * n:2]]
    print(" ".join(map(str, solve(n, k, t, xs, ys))))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// return the final cluster of every address
function solve(n, k, t, xs, ys) {
  // Write your solution here
  return new Array(n).fill(0);
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const k = nextInt();
  const t = nextInt();
  const xs = [];
  const ys = [];
  for (let i = 0; i < n; i++) {
    xs.push(nextInt());
    ys.push(nextInt());
  }
  console.log(solve(n, k, t, xs, ys).join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// return the final cluster of every address
vector<int> solve(int n, int k, int t, const vector<long long>& xs, const vector<long long>& ys) {
    // Write your solution here
    return vector<int>(n, 0);
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, k, t;
    cin >> n >> k >> t;
    vector<long long> xs(n), ys(n);
    for (int i = 0; i < n; i++) cin >> xs[i] >> ys[i];
    vector<int> res = solve(n, k, t, xs, ys);
    for (int i = 0; i < (int)res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // return the final cluster of every address
    static int[] solve(int n, int k, int t, long[] xs, long[] ys) {
        // Write your solution here
        return new int[n];
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int k = in.nextInt();
        int t = in.nextInt();
        long[] xs = new long[n];
        long[] ys = new long[n];
        for (int i = 0; i < n; i++) {
            xs[i] = in.nextLong();
            ys[i] = in.nextLong();
        }
        int[] res = solve(n, k, t, xs, ys);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < res.length; i++) {
            if (i > 0) sb.append(' ');
            sb.append(res[i]);
        }
        System.out.println(sb);
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n + k)",
    approach:
      "Simulate Lloyd's algorithm exactly as specified: each round computes all n·k squared distances with integer arithmetic (strict < keeps the smallest index on ties), compares the new labels with the previous ones, then recomputes each centre from per-cluster sums and counts with floor division. That is O(T·n·k) time — linear in n for the bounded k and T — and needs no floating point.",
  },
  followUps: [
    "Why does picking the first k points as initial centres make k-means sensitive to input order, and how does k-means++ help?",
    "Standard k-means uses real-valued means. What changes (and what can go wrong with convergence) when centres are rounded to the grid?",
    "How would you choose k for real delivery data?",
    "With millions of addresses, how would you speed up the assignment step?",
  ],
  hints: [
    "Follow the rounds literally: assign, check for changes, then move the centres.",
    "Use integer squared distances and a strict comparison so ties keep the smaller cluster number.",
    "Keep per-cluster sums and counts; floor-divide (all coordinates are non-negative) and leave empty clusters where they are.",
  ],
  timeLimitMs: 2000,
  reference,
  generate,
  edgeCases: [
    "1 1 1\n5 5\n",
    "4 2 3\n1 1\n1 1\n1 1\n1 1\n",
    "4 3 5\n0 0\n0 0\n10 10\n10 0\n",
    "6 3 30\n0 0\n10000 10000\n0 10000\n10000 0\n5000 5000\n1 1\n",
    "5 2 30\n0 0\n2 0\n3 0\n9 0\n10 0\n",
  ],
  randomSizes: [8, 40, 300, 1500],
  large: [
    3000,
    (rng) => {
      // uniform points: centres keep drifting, so all 30 rounds run
      const n = 3000;
      const pts = Array.from({ length: n }, () => `${randInt(rng, 0, 10000)} ${randInt(rng, 0, 10000)}`);
      return `${n} 8 30\n${pts.join("\n")}\n`;
    },
  ],
  scaling: {
    sizes: [375, 750, 1500, 3000],
    generate: (rng, n) => {
      const k = Math.min(8, n);
      const pts = Array.from({ length: n }, () => `${randInt(rng, 0, 10000)} ${randInt(rng, 0, 10000)}`);
      return `${n} ${k} 10\n${pts.join("\n")}\n`;
    },
  },
});
