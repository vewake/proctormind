import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const d = t.int();
  const s = t.ints(n);
  let lo = 0;
  let hi = 0;
  for (const x of s) {
    lo = Math.max(lo, x);
    hi += x;
  }
  const feasible = (cap: number): boolean => {
    let days = 1;
    let cur = 0;
    for (const x of s) {
      if (cur + x > cap) {
        days++;
        cur = 0;
        if (days > d) return false;
      }
      cur += x;
    }
    return true;
  };
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (feasible(mid)) hi = mid;
    else lo = mid + 1;
  }
  return String(lo);
}

function generate(rng: Rng, n: number): string {
  const hiSize = n <= 8 ? 9 : rng() < 0.5 ? 1000 : 1_000_000_000;
  const s = Array.from({ length: n }, () => randInt(rng, 1, hiSize));
  const d = randInt(rng, 1, n);
  return `${n} ${d}\n${s.join(" ")}\n`;
}

export default defineCoding({
  id: "code-batch-capacity",
  title: "Minimum Worker Capacity",
  difficulty: 4,
  topics: ["binary-search", "greedy", "arrays"],
  tags: ["binary-search", "greedy", "arrays", "scheduling", "cloud", "backend"],
  statement: `
A nightly job queue holds \`n\` jobs that **must run in the given order**. Job \`i\` has size \`s_i\`.
The jobs are split into at most \`d\` **consecutive** batches, one batch per day, and a single worker
processes each batch. A worker with capacity \`C\` can process a batch only if the batch's total size
is at most \`C\`.

Find the **minimum capacity \`C\`** that lets all jobs finish within \`d\` days.
`,
  inputFormat: `
The first line contains two integers \`n d\`.
The second line contains \`n\` integers — the job sizes in queue order.
`,
  outputFormat: "Print a single integer — the minimum capacity.",
  constraints: ["1 ≤ d ≤ n ≤ 10^5", "1 ≤ s_i ≤ 10^9", "The total size can reach 10^14 — use 64-bit integers"],
  examples: [
    {
      input: "6 3\n4 2 7 1 3 5",
      output: "8",
      explanation: "Batches [4, 2] [7, 1] [3, 5] have totals 6, 8, 8. With C = 7 you would need 4 days.",
    },
    {
      input: "3 3\n9 1 1",
      output: "9",
      explanation: "The capacity can never be below the largest single job.",
    },
    {
      input: "4 1\n5 5 5 5",
      output: "20",
      explanation: "With one day, everything is one batch.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, d, sizes):
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    n, d = int(data[0]), int(data[1])
    sizes = list(map(int, data[2:2 + n]))
    print(solve(n, d, sizes))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(n, d, sizes) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const d = nextInt();
  const sizes = [];
  for (let i = 0; i < n; i++) sizes.push(nextInt());
  console.log(String(solve(n, d, sizes)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

long long solve(int n, int d, const vector<long long>& sizes) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, d;
    cin >> n >> d;
    vector<long long> sizes(n);
    for (auto& x : sizes) cin >> x;
    cout << solve(n, d, sizes) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static long solve(int n, int d, long[] sizes) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int d = in.nextInt();
        long[] sizes = new long[n];
        for (int i = 0; i < n; i++) sizes[i] = in.nextLong();
        System.out.println(solve(n, d, sizes));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n log n)",
    space: "O(1)",
    approach:
      "Binary search on C in [max(s), sum(s)]. Feasibility is monotonic (a larger capacity never needs more days) and is checked greedily in O(n): fill each day until the next job would overflow, then start a new day. O(n · log(sum)) total.",
  },
  followUps: [
    "Why is feasibility monotonic in C, and why does that justify binary search?",
    "Convince me the greedy check — pack each day as full as possible — never uses more days than necessary.",
    "If jobs could be reordered, how hard does the problem become?",
    "What are your search bounds, which values need 64-bit integers, and how do you avoid overflow in the midpoint?",
  ],
  hints: [
    "Turn the question around: for a given capacity C, can you check quickly whether d days suffice?",
    "For a fixed C, greedily put jobs into the current day until the next one doesn't fit — that minimises the number of days.",
    "If C works, every larger C works too. Binary search for the smallest C between max(s) and sum(s).",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1 1\n7\n", "5 5\n3 1 4 1 5\n", "5 2\n1 1 1 1 100\n", "3 2\n1000000000 1000000000 1000000000\n"],
  randomSizes: [8, 60, 2000, 20000],
  large: [
    (rng) => `100000 7\n${Array.from({ length: 100000 }, () => randInt(rng, 1, 1_000_000_000)).join(" ")}\n`,
    (rng) => `100000 99999\n${Array.from({ length: 100000 }, () => randInt(rng, 999_999_000, 1_000_000_000)).join(" ")}\n`,
  ],
  scaling: {
    sizes: [3125, 6250, 12500, 25000, 50000],
    generate: (rng, n) => `${n} ${Math.max(1, Math.floor(n / 10))}\n${Array.from({ length: n }, () => randInt(rng, 1, 1_000_000_000)).join(" ")}\n`,
  },
});
