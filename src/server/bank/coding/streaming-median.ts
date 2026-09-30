import { defineCoding, Heap, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const low = new Heap<number>((a, b) => a > b); // max-heap: smaller half (holds ceil(m/2))
  const high = new Heap<number>((a, b) => a < b); // min-heap: larger half
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = t.int();
    if (low.size === 0 || x <= (low.peek() as number)) low.push(x);
    else high.push(x);
    if (low.size > high.size + 1) high.push(low.pop() as number);
    else if (high.size > low.size) low.push(high.pop() as number);
    out.push(low.peek() as number);
  }
  return out.join(" ");
}

function generate(rng: Rng, n: number): string {
  const mode = rng();
  const hi = n <= 8 ? 6 : mode < 0.3 ? 20 : 1_000_000_000;
  let a = Array.from({ length: n }, () => randInt(rng, 0, hi));
  if (mode > 0.85) a = a.sort((x, y) => x - y); // sorted input stresses heap balancing
  return `${n}\n${a.join(" ")}\n`;
}

export default defineCoding({
  id: "code-streaming-median",
  title: "Streaming Median Latency",
  difficulty: 4,
  topics: ["heap", "streaming", "design"],
  tags: ["heap", "streaming", "statistics", "data", "logging", "data-structures"],
  statement: `
A latency monitor receives request latencies one at a time and, **after every new measurement**, shows
the median of all measurements so far.

With \`m\` measurements, the monitor shows the **lower median**: the \`⌈m/2⌉\`-th smallest value
(1-indexed). For odd \`m\` that is the middle value; for even \`m\` it is the smaller of the two middle
values.

Print the value shown after each of the \`n\` measurements.
`,
  inputFormat: `
The first line contains an integer \`n\`.
The second line contains \`n\` integers — the latencies in arrival order.
`,
  outputFormat: "Print `n` integers separated by spaces: the lower median after each measurement.",
  constraints: ["1 ≤ n ≤ 2·10^5", "0 ≤ latency ≤ 10^9"],
  examples: [
    {
      input: "5\n5 15 1 3 8",
      output: "5 5 5 3 5",
      explanation: "After four values {1, 3, 5, 15} the two middle values are 3 and 5; the lower one, 3, is shown.",
    },
    {
      input: "3\n10 20 30",
      output: "10 10 20",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, latencies):
    # return the list of lower medians after each measurement
    # Write your solution here
    return [0] * n


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    latencies = list(map(int, data[1:1 + n]))
    print(" ".join(map(str, solve(n, latencies))))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// return the array of lower medians after each measurement
function solve(n, latencies) {
  // Write your solution here
  return new Array(n).fill(0);
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const latencies = [];
  for (let i = 0; i < n; i++) latencies.push(nextInt());
  console.log(solve(n, latencies).join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// return the lower medians after each measurement
vector<long long> solve(int n, const vector<long long>& latencies) {
    // Write your solution here
    return vector<long long>(n, 0);
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    cin >> n;
    vector<long long> latencies(n);
    for (auto& x : latencies) cin >> x;
    vector<long long> res = solve(n, latencies);
    for (int i = 0; i < (int)res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // return the lower medians after each measurement
    static long[] solve(int n, long[] latencies) {
        // Write your solution here
        return new long[n];
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        long[] latencies = new long[n];
        for (int i = 0; i < n; i++) latencies[i] = in.nextLong();
        long[] res = solve(n, latencies);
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
    time: "O(n log n)",
    space: "O(n)",
    approach:
      "Two heaps: a max-heap with the smaller half (size ⌈m/2⌉) and a min-heap with the larger half. Insert into the correct side, then rebalance by moving one top element so the size invariant holds; the lower median is the max-heap's top. O(log n) per measurement.",
  },
  followUps: [
    "What invariant do the two heaps maintain, and how do you restore it after each insert?",
    "Old measurements should expire: the median of only the last k values. What changes?",
    "At millions of requests per second, dashboards use approximate quantiles (t-digest, HDR histogram). What do you trade away and why is it acceptable?",
    "If latencies were bounded to 0–1000 ms, what simpler structure would give O(1) or O(log 1000) per update?",
  ],
  hints: [
    "Re-sorting after every measurement is O(n² log n). You only ever need the element in the middle.",
    "Split the values into a lower half and an upper half; the median sits on the boundary.",
    "A max-heap for the lower half and a min-heap for the upper half give the boundary in O(1); keep their sizes within one.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1\n42\n", "2\n7 3\n", "6\n1 1 1 1 1 1\n", "6\n6 5 4 3 2 1\n", "4\n1000000000 0 1000000000 0\n"],
  randomSizes: [8, 50, 2000, 30000],
  large: [
    200000,
    (rng) => {
      const n = 200000;
      const a = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1_000_000_000 - randInt(rng, 0, 1000) : randInt(rng, 0, 1000)));
      return `${n}\n${a.join(" ")}\n`;
    },
  ],
  scaling: {
    sizes: [6250, 12500, 25000, 50000, 100000],
    generate: (rng, n) => `${n}\n${Array.from({ length: n }, () => randInt(rng, 0, 1_000_000_000)).join(" ")}\n`,
  },
});
