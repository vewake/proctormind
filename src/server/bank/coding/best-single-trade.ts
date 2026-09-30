import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  let min = Infinity;
  let best = 0;
  for (let i = 0; i < n; i++) {
    const p = t.int();
    if (p - min > best) best = p - min;
    if (p < min) min = p;
  }
  return String(best);
}

function generate(rng: Rng, n: number): string {
  const hi = n <= 10 ? 20 : 1_000_000_000;
  const prices = Array.from({ length: n }, () => randInt(rng, 1, hi));
  return `${n}\n${prices.join(" ")}\n`;
}

export default defineCoding({
  id: "code-best-single-trade",
  title: "Best Single Trade",
  difficulty: 1,
  topics: ["arrays", "greedy"],
  tags: ["arrays", "greedy", "algorithms", "cloud", "data"],
  statement: `
A cost-optimisation service tracks the hourly spot price of a block of cloud compute credits. You may
**buy once** and **sell once, strictly later**, and you want the largest possible profit.

Given the prices in chronological order, print the maximum profit you can make. If no trade makes a
profit, print \`0\` (you simply don't trade).
`,
  inputFormat: `
The first line contains an integer \`n\` — the number of hours.
The second line contains \`n\` integers \`p1 p2 … pn\` — the price in each hour.
`,
  outputFormat: "Print a single integer — the maximum profit (0 if no profitable trade exists).",
  constraints: ["1 ≤ n ≤ 2·10^5", "1 ≤ pi ≤ 10^9"],
  examples: [
    {
      input: "6\n7 1 5 3 6 4",
      output: "5",
      explanation: "Buy in hour 2 at price 1 and sell in hour 5 at price 6.",
    },
    {
      input: "5\n9 7 4 3 1",
      output: "0",
      explanation: "Prices only fall, so the best choice is not to trade.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, prices):
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    prices = list(map(int, data[1:1 + n]))
    print(solve(n, prices))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(n, prices) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const prices = [];
  for (let i = 0; i < n; i++) prices.push(nextInt());
  console.log(String(solve(n, prices)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

long long solve(int n, const vector<long long>& prices) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    cin >> n;
    vector<long long> prices(n);
    for (auto& p : prices) cin >> p;
    cout << solve(n, prices) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static long solve(int n, long[] prices) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        long[] prices = new long[n];
        for (int i = 0; i < n; i++) prices[i] = in.nextLong();
        System.out.println(solve(n, prices));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(1)",
    approach:
      "Scan left to right keeping the minimum price seen so far; at each hour the best sale ending there is price − minSoFar. Track the maximum of those differences (never below 0).",
  },
  followUps: [
    "Why is it enough to remember only the minimum price so far — what would a counter-example to that look like if it existed?",
    "How would you solve it if you could make as many buy/sell trades as you like (one position at a time)?",
    "What changes with at most two trades, or with a fixed fee per trade?",
    "How would you also report the buy and sell hours, choosing the earliest pair when there are ties?",
  ],
  hints: [
    "For each possible selling hour, which buying hour is the best one?",
    "The best buying hour for a sale at hour i is the cheapest hour before i — keep it as you scan.",
  ],
  timeLimitMs: 2000,
  reference,
  generate,
  edgeCases: [
    "1\n5\n",
    "2\n1 1000000000\n",
    "2\n1000000000 1\n",
    "5\n3 3 3 3 3\n",
    "8\n5 4 3 2 8 1 2 6\n",
  ],
  randomSizes: [10, 50, 1000, 20000],
  large: [
    200000,
    (rng) => {
      // strictly decreasing except for one late spike — the brute force scans everything
      const n = 200000;
      const p = Array.from({ length: n }, (_, i) => 1_000_000_000 - i * 4000 - randInt(rng, 0, 3000));
      p[n - 1] = 999_999_999;
      return `${n}\n${p.join(" ")}\n`;
    },
  ],
  scaling: { sizes: [12500, 25000, 50000, 100000, 200000] },
});
