import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const m = t.int();
  const n = t.int();
  const size: number[] = [];
  const price: number[] = [];
  for (let i = 0; i < m; i++) {
    size.push(t.int());
    price.push(t.int());
  }
  // dp[q] = cheapest way to get at least q credits
  const dp = new Float64Array(n + 1).fill(Infinity);
  dp[0] = 0;
  for (let q = 1; q <= n; q++) {
    let best = Infinity;
    for (let i = 0; i < m; i++) {
      const prev = q > size[i] ? q - size[i] : 0;
      const v = dp[prev] + price[i];
      if (v < best) best = v;
    }
    dp[q] = best;
  }
  return String(dp[n]);
}

function bundlesInput(rng: Rng, m: number, n: number, maxSize: number): string {
  const lines: string[] = [];
  const unit = randInt(rng, 5, 50);
  for (let i = 0; i < m; i++) {
    const s = randInt(rng, 1, Math.max(1, maxSize));
    // bulk discount of 0–45 % with noise, so no single bundle dominates
    const discount = 1 - Math.min(0.45, (s / Math.max(1, maxSize)) * 0.4 + rng() * 0.1);
    const p = Math.min(1_000_000, Math.max(1, Math.round(s * unit * discount + randInt(rng, 0, unit))));
    lines.push(`${s} ${p}`);
  }
  return `${m} ${n}\n${lines.join("\n")}\n`;
}

function generate(rng: Rng, n: number): string {
  if (n <= 8) return bundlesInput(rng, randInt(rng, 1, 3), n, randInt(rng, 1, 8));
  return bundlesInput(rng, randInt(rng, 1, 20), n, Math.max(1, Math.min(50000, Math.floor(n / randInt(rng, 1, 20)))));
}

export default defineCoding({
  id: "code-credit-bundles",
  title: "Checkout Bundle Optimizer",
  difficulty: 4,
  topics: ["dp", "knapsack"],
  tags: ["dp", "payments", "backend", "algorithms", "greedy"],
  statement: `
A checkout page sells API credits in \`m\` bundle types with tiered discounts: bundle \`i\` gives \`s_i\`
credits for \`p_i\` rupees. A customer needs **at least \`n\` credits** and may buy any number of each
bundle type (including zero). Buying more credits than needed is allowed.

Print the minimum total price.

Careful: always picking the bundle with the best price per credit does **not** always give the cheapest
cart.
`,
  inputFormat: `
The first line contains two integers \`m n\` — the number of bundle types and the credits needed.
Each of the next \`m\` lines contains two integers \`s_i p_i\`.
`,
  outputFormat: "Print a single integer — the minimum total price.",
  constraints: ["1 ≤ m ≤ 20", "1 ≤ n ≤ 5·10^4", "1 ≤ s_i ≤ 5·10^4, 1 ≤ p_i ≤ 10^6", "The answer can exceed 32-bit range"],
  examples: [
    {
      input: "3 10\n1 3\n4 10\n6 14",
      output: "24",
      explanation:
        "Buy one 6-credit and one 4-credit bundle (exactly 10 credits for 24). Taking the best per-credit bundle (6 for 14) twice costs 28.",
    },
    {
      input: "2 5\n3 4\n10 7",
      output: "7",
      explanation: "Two 3-credit bundles cost 8, but a single 10-credit bundle costs only 7 — overbuying wins.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, bundles):
    # bundles: list of (credits, price)
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    m, n = int(data[0]), int(data[1])
    bundles = [(int(data[2 + 2 * i]), int(data[3 + 2 * i])) for i in range(m)]
    print(solve(n, bundles))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// bundles: array of [credits, price]
function solve(n, bundles) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const m = nextInt();
  const n = nextInt();
  const bundles = [];
  for (let i = 0; i < m; i++) bundles.push([nextInt(), nextInt()]);
  console.log(String(solve(n, bundles)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// bundles: (credits, price)
long long solve(int n, const vector<pair<long long, long long>>& bundles) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int m, n;
    cin >> m >> n;
    vector<pair<long long, long long>> bundles(m);
    for (auto& b : bundles) cin >> b.first >> b.second;
    cout << solve(n, bundles) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // bundle i gives credits[i] credits for price[i]
    static long solve(int n, int[] credits, long[] price) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int m = in.nextInt();
        int n = in.nextInt();
        int[] credits = new int[m];
        long[] price = new long[m];
        for (int i = 0; i < m; i++) {
            credits[i] = in.nextInt();
            price[i] = in.nextLong();
        }
        System.out.println(solve(n, credits, price));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n)",
    approach:
      "Unbounded knapsack over the credit count: dp[q] = cheapest way to obtain at least q credits = min over bundles of dp[max(0, q − s_i)] + p_i, with dp[0] = 0. Clamping at 0 handles overbuying. O(n·m) time with m ≤ 20 bundle types (linear in n), O(n) memory.",
  },
  followUps: [
    "Give a small example where the greedy “best price per credit first” strategy fails, and explain why DP doesn't.",
    "How does your recurrence handle overbuying — why is clamping q − s at 0 correct?",
    "How would you also print which bundles to buy?",
    "What if each bundle type could be bought at most once (a limited-stock promo)? What changes in the loop order?",
  ],
  hints: [
    "Greedy by unit price fails. Think about the best cost for every smaller requirement first.",
    "Let dp[q] be the cheapest price for at least q credits; the last bundle bought was one of the m types.",
    "dp[q] = min over bundles of dp[max(0, q − s)] + p. Build it up from q = 1 to n.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1 1\n1 1\n", "1 50000\n1 1000000\n", "2 7\n7 100\n1 10\n", "3 9\n5 8\n5 8\n50000 9\n"],
  randomSizes: [8, 60, 1500, 20000],
  large: [
    (rng) => bundlesInput(rng, 20, 50000, 400),
    () => `20 50000\n${Array.from({ length: 20 }, (_, i) => `${i + 1} ${(i + 1) * 1000 - i * i}`).join("\n")}\n`,
  ],
  scaling: {
    sizes: [3125, 6250, 12500, 25000, 50000],
    generate: (rng, n) => bundlesInput(rng, 20, n, Math.max(1, Math.floor(n / 10))),
  },
});
