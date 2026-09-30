import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const thr = t.int();
  const a = t.ints(n);
  const target = thr * k;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    sum += a[i];
    if (i >= k) sum -= a[i - k];
    if (i >= k - 1 && sum >= target) count++;
  }
  return String(count);
}

function generate(rng: Rng, n: number): string {
  const k = randInt(rng, 1, n);
  const bound = n <= 10 ? 5 : pickBound(rng);
  const a = Array.from({ length: n }, () => randInt(rng, -bound, bound));
  const thr = randInt(rng, -Math.ceil(bound / 4), Math.ceil(bound / 4));
  return `${n} ${k} ${thr}\n${a.join(" ")}\n`;
}

function pickBound(rng: Rng): number {
  return rng() < 0.5 ? 50 : 1_000_000;
}

export default defineCoding({
  id: "code-sensor-window-alerts",
  title: "Sensor Window Alerts",
  difficulty: 2,
  topics: ["sliding-window", "prefix-sum", "arrays"],
  tags: ["sliding-window", "prefix-sum", "arrays", "streaming", "data", "embedded", "ml"],
  statement: `
An industrial temperature sensor emits one integer reading per second. The monitoring service raises
an alert for **every window of \`k\` consecutive readings whose average is at least \`t\`**. Windows
overlap: a series of \`n\` readings has \`n − k + 1\` windows.

Count how many windows raise an alert.

Averages can be fractional — compare them exactly (no rounding).
`,
  inputFormat: `
The first line contains three integers \`n k t\`.
The second line contains \`n\` integers — the readings in order.
`,
  outputFormat: "Print a single integer — the number of windows whose average is at least `t`.",
  constraints: ["1 ≤ k ≤ n ≤ 2·10^5", "−10^6 ≤ reading ≤ 10^6", "−10^6 ≤ t ≤ 10^6", "Window sums can exceed 32-bit range"],
  examples: [
    {
      input: "6 3 5\n4 6 5 2 9 7",
      output: "3",
      explanation: "Window sums are 15, 13, 16, 18 against a target of 3·5 = 15, so windows 1, 3 and 4 alert.",
    },
    {
      input: "4 2 -1\n-3 1 -2 -1",
      output: "2",
      explanation: "Sums −2, −1, −3 against a target of −2: the first two windows alert.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, k, t, readings):
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    n, k, t = int(data[0]), int(data[1]), int(data[2])
    readings = list(map(int, data[3:3 + n]))
    print(solve(n, k, t, readings))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(n, k, t, readings) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const k = nextInt();
  const t = nextInt();
  const readings = [];
  for (let i = 0; i < n; i++) readings.push(nextInt());
  console.log(String(solve(n, k, t, readings)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

long long solve(int n, int k, long long t, const vector<long long>& readings) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, k;
    long long t;
    cin >> n >> k >> t;
    vector<long long> readings(n);
    for (auto& x : readings) cin >> x;
    cout << solve(n, k, t, readings) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static long solve(int n, int k, long t, long[] readings) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int k = in.nextInt();
        long t = in.nextLong();
        long[] readings = new long[n];
        for (int i = 0; i < n; i++) readings[i] = in.nextLong();
        System.out.println(solve(n, k, t, readings));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(1)",
    approach:
      "Fixed-size sliding window: maintain the running sum of the last k readings (add the new reading, subtract the one leaving). A window alerts iff sum ≥ t·k — integer comparison, no division. Use 64-bit integers.",
  },
  followUps: [
    "Why compare sum ≥ t·k rather than computing the average? What could go wrong with floating point?",
    "Which values can overflow a 32-bit integer here, and what types did you choose?",
    "How would you adapt this if the readings arrive as an unbounded live stream?",
    "What if the window were defined by time — the last 60 seconds — and readings arrive at irregular timestamps?",
  ],
  hints: [
    "Recomputing each window sum from scratch costs O(k) per window. Consecutive windows share k − 1 readings.",
    "Slide the window: add the reading that enters and subtract the one that leaves.",
    "Avoid division: average ≥ t is the same as sum ≥ t·k.",
  ],
  timeLimitMs: 2000,
  reference,
  generate,
  edgeCases: [
    "1 1 0\n0\n",
    "1 1 5\n4\n",
    "5 5 3\n3 3 3 3 3\n",
    "5 1 -2\n-3 -2 -1 -2 -5\n",
    "3 2 1000000\n1000000 1000000 999999\n",
  ],
  randomSizes: [10, 60, 1000, 30000],
  large: [
    200000,
    (rng) => {
      // overflow trap: all readings near 10^6, k = n, sum ≈ 2·10^11
      const n = 200000;
      const a = Array.from({ length: n }, () => randInt(rng, 999_990, 1_000_000));
      return `${n} ${n} 999995\n${a.join(" ")}\n`;
    },
  ],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => {
      const k = Math.max(1, Math.floor(n / 2));
      const a = Array.from({ length: n }, () => randInt(rng, -1000, 1000));
      return `${n} ${k} 0\n${a.join(" ")}\n`;
    },
  },
});
