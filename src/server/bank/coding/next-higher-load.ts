import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const a = t.ints(n);
  const ans = new Array<number>(n).fill(0);
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    while (stack.length && a[stack[stack.length - 1]] < a[i]) {
      const j = stack.pop() as number;
      ans[j] = i - j;
    }
    stack.push(i);
  }
  return ans.join(" ");
}

function generate(rng: Rng, n: number): string {
  const mode = rng();
  let a: number[];
  if (n <= 8) a = Array.from({ length: n }, () => randInt(rng, 0, 4));
  else if (mode < 0.4) a = Array.from({ length: n }, () => randInt(rng, 0, 1_000_000_000));
  else if (mode < 0.6) a = Array.from({ length: n }, () => randInt(rng, 0, 100));
  else a = decreasingish(rng, n);
  return `${n}\n${a.join(" ")}\n`;
}

/** Mostly decreasing with small bumps — the adversarial case for a nested-loop scan. */
function decreasingish(rng: Rng, n: number): number[] {
  const step = Math.max(1, Math.floor(1_000_000_000 / (n + 1)));
  return Array.from({ length: n }, (_, i) => Math.max(0, 1_000_000_000 - i * step - randInt(rng, 0, step * 2)));
}

export default defineCoding({
  id: "code-next-higher-load",
  title: "Next Higher CPU Load",
  difficulty: 3,
  topics: ["stack", "monotonic-stack", "arrays"],
  tags: ["stack", "arrays", "data-structures", "devops", "cloud"],
  statement: `
A capacity-planning tool looks at a server's CPU load sampled once per minute. For every minute \`i\`, it
wants to know **how many minutes it takes until the load is strictly higher** than at minute \`i\`. If
the load never gets strictly higher later in the series, the answer for that minute is \`0\`.
`,
  inputFormat: `
The first line contains an integer \`n\` — the number of samples.
The second line contains \`n\` integers — the load at each minute.
`,
  outputFormat: "Print `n` integers separated by spaces: the waiting time for each minute, in order.",
  constraints: ["1 ≤ n ≤ 2·10^5", "0 ≤ load ≤ 10^9"],
  examples: [
    {
      input: "8\n30 40 35 32 38 45 20 50",
      output: "1 4 2 1 1 2 1 0",
      explanation: "After the 40 at minute 2 the load first exceeds 40 at minute 6 (45), 4 minutes later.",
    },
    {
      input: "4\n5 5 5 5",
      output: "0 0 0 0",
      explanation: "Equal loads are not strictly higher.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, load):
    # Write your solution here
    return [0] * n


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    load = list(map(int, data[1:1 + n]))
    print(" ".join(map(str, solve(n, load))))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(n, load) {
  // Write your solution here
  return new Array(n).fill(0);
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const load = [];
  for (let i = 0; i < n; i++) load.push(nextInt());
  console.log(solve(n, load).join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

vector<int> solve(int n, const vector<long long>& load) {
    // Write your solution here
    return vector<int>(n, 0);
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    cin >> n;
    vector<long long> load(n);
    for (auto& x : load) cin >> x;
    vector<int> res = solve(n, load);
    for (int i = 0; i < (int)res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static int[] solve(int n, long[] load) {
        // Write your solution here
        return new int[n];
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        long[] load = new long[n];
        for (int i = 0; i < n; i++) load[i] = in.nextLong();
        int[] res = solve(n, load);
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
    space: "O(n)",
    approach:
      "Monotonic stack of indices whose answer is still unknown, with non-increasing loads from bottom to top. For each new minute i, pop every index j with load[j] < load[i] and set ans[j] = i − j, then push i. Indices left on the stack get 0. Each index is pushed and popped once.",
  },
  followUps: [
    "There is a while loop inside a for loop. Why is the total running time still O(n)?",
    "How would you change it to find the previous higher load, or the next lower load?",
    "If samples arrive live, can you emit each answer as soon as it is known? What stays buffered?",
    "How does this relate to the classic “stock span” problem or to the largest rectangle in a histogram?",
  ],
  hints: [
    "The naive approach scans forward from every minute — O(n²) when the load keeps falling.",
    "Keep the minutes that are still waiting for a higher load. Which of them does a new, higher sample resolve?",
    "The waiting minutes always have non-increasing loads — a stack where you pop from the top while the new load is higher.",
  ],
  timeLimitMs: 2500,
  reference,
  generate,
  edgeCases: ["1\n7\n", "2\n1 2\n", "2\n2 1\n", "6\n1 2 3 4 5 6\n", "7\n9 1 1 1 1 1 10\n"],
  randomSizes: [8, 50, 2000, 30000],
  large: [(rng) => `200000\n${decreasingish(rng, 200000).join(" ")}\n`, 200000],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => `${n}\n${decreasingish(rng, n).join(" ")}\n`,
  },
});
