import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const seen = new Map<number, number>([[0, 1]]);
  let prefix = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    prefix += t.int();
    count += seen.get(prefix - k) ?? 0;
    seen.set(prefix, (seen.get(prefix) ?? 0) + 1);
  }
  return String(count);
}

function generate(rng: Rng, n: number): string {
  const bound = n <= 8 ? 2 : rng() < 0.6 ? 3 : 10000;
  const a = Array.from({ length: n }, () => randInt(rng, -bound, bound));
  let k: number;
  if (rng() < 0.7) {
    // the sum of a random subarray, so matches exist
    const l = randInt(rng, 0, n - 1);
    const r = randInt(rng, l, Math.min(n - 1, l + randInt(rng, 0, 50)));
    k = a.slice(l, r + 1).reduce((s, x) => s + x, 0);
  } else k = randInt(rng, -3 * bound, 3 * bound);
  return `${n} ${k}\n${a.join(" ")}\n`;
}

export default defineCoding({
  id: "code-net-flow-periods",
  title: "Balanced Cash-Flow Periods",
  difficulty: 3,
  topics: ["prefix-sum", "hashing", "arrays"],
  tags: ["prefix-sum", "hashing", "arrays", "payments", "data", "backend"],
  statement: `
A wallet's ledger stores the **net change** of a merchant's balance for each of \`n\` consecutive days:
positive for net inflow, negative for net outflow. Reconciliation flags every **period of consecutive
days whose total net change is exactly \`k\`**.

Count the periods (contiguous, non-empty ranges of days). Different start or end days make different
periods, even if they have the same total.
`,
  inputFormat: `
The first line contains two integers \`n k\`.
The second line contains \`n\` integers — the daily net changes.
`,
  outputFormat: "Print a single integer — the number of periods whose total is exactly `k`.",
  constraints: [
    "1 ≤ n ≤ 2·10^5",
    "−10^4 ≤ daily change ≤ 10^4",
    "−10^9 ≤ k ≤ 10^9",
    "The answer can be as large as n(n+1)/2 — use 64-bit integers",
  ],
  examples: [
    {
      input: "5 3\n1 2 -1 1 3",
      output: "4",
      explanation: "The periods are [1, 2], [1, 2, −1, 1], [−1, 1, 3] and [3].",
    },
    {
      input: "4 0\n0 0 0 0",
      output: "10",
      explanation: "Every one of the 4·5/2 = 10 periods sums to 0.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, k, changes):
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    n, k = int(data[0]), int(data[1])
    changes = list(map(int, data[2:2 + n]))
    print(solve(n, k, changes))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(n, k, changes) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const k = nextInt();
  const changes = [];
  for (let i = 0; i < n; i++) changes.push(nextInt());
  console.log(String(solve(n, k, changes)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

long long solve(int n, long long k, const vector<long long>& changes) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    long long k;
    cin >> n >> k;
    vector<long long> changes(n);
    for (auto& x : changes) cin >> x;
    cout << solve(n, k, changes) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static long solve(int n, long k, long[] changes) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        long k = in.nextLong();
        long[] changes = new long[n];
        for (int i = 0; i < n; i++) changes[i] = in.nextLong();
        System.out.println(solve(n, k, changes));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n)",
    approach:
      "Prefix sums: the period (i, j] sums to k iff P[j] − P[i] = k. Scan once keeping a hash map from prefix value to how many times it has occurred (seeded with {0: 1}); at each day add count[P − k] to the answer, then record P. Negative values rule out a sliding window.",
  },
  followUps: [
    "Why doesn't a two-pointer sliding window work here, when it does for “all values positive”?",
    "What is the largest possible answer, and what breaks in Java or C++ if you store it in an int?",
    "How would you return the longest such period instead of the count?",
    "An attacker controls the ledger values. How could they make hash-map lookups slow, and how do languages defend against that?",
  ],
  hints: [
    "Let P[j] be the sum of the first j days. The sum of days i+1..j is P[j] − P[i].",
    "For each j you need the number of earlier i with P[i] = P[j] − k — keep counts of prefix sums in a hash map.",
    "Seed the map with prefix 0 seen once, so periods starting at day 1 are counted.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: [
    "1 5\n5\n",
    "1 5\n4\n",
    "3 -2\n-1 -1 -1\n",
    "6 0\n1 -1 1 -1 1 -1\n",
    "2 1000000000\n10000 10000\n",
  ],
  randomSizes: [8, 60, 2000, 30000],
  large: [() => `200000 0\n${new Array<string>(200000).fill("0").join(" ")}\n`, 200000],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => `${n} 0\n${Array.from({ length: n }, () => randInt(rng, -3, 3)).join(" ")}\n`,
  },
});
