import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const iv: [number, number][] = [];
  for (let i = 0; i < n; i++) iv.push([t.int(), t.int()]);
  iv.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let visits = 0;
  let total = 0;
  let curS = iv[0][0];
  let curE = iv[0][1];
  for (let i = 1; i < n; i++) {
    const [s, e] = iv[i];
    if (s <= curE) curE = Math.max(curE, e);
    else {
      visits++;
      total += curE - curS;
      curS = s;
      curE = e;
    }
  }
  visits++;
  total += curE - curS;
  return `${visits} ${total}`;
}

function generate(rng: Rng, n: number): string {
  const span = n <= 8 ? 20 : rng() < 0.5 ? Math.max(10, n * 3) : 1_000_000_000;
  const maxLen = n <= 8 ? 6 : Math.max(1, Math.floor(span / Math.max(1, n)) * randInt(rng, 1, 3));
  const lines: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = randInt(rng, 0, span);
    const e = Math.min(1_000_000_000, s + randInt(rng, 0, maxLen));
    lines.push(`${s} ${e}`);
  }
  return `${n}\n${lines.join("\n")}\n`;
}

export default defineCoding({
  id: "code-merge-user-sessions",
  title: "Merge User Sessions",
  difficulty: 2,
  topics: ["intervals", "sorting", "greedy"],
  tags: ["intervals", "sorting", "greedy", "backend", "data", "databases"],
  statement: `
A product-analytics pipeline records each burst of user activity as a session \`[start, end]\`
(seconds since midnight). Sessions arrive **unsorted** from many devices. Two sessions belong to the
same **visit** if they overlap or touch — i.e. one starts at or before the moment the other ends.
Merging is transitive: a chain of overlapping sessions forms one visit.

Report the number of visits and the total active time, where a visit \`[s, e]\` contributes \`e − s\`
seconds.
`,
  inputFormat: `
The first line contains an integer \`n\` — the number of sessions.
Each of the next \`n\` lines contains two integers \`start end\`.
`,
  outputFormat: "Print two integers separated by a space: the number of visits and the total active seconds.",
  constraints: ["1 ≤ n ≤ 2·10^5", "0 ≤ start ≤ end ≤ 10^9"],
  examples: [
    {
      input: "4\n1 3\n8 10\n2 6\n10 12",
      output: "2 9",
      explanation: "[1,3] and [2,6] merge into [1,6]; [8,10] and [10,12] touch and merge into [8,12]. Active time 5 + 4 = 9.",
    },
    {
      input: "3\n5 5\n1 2\n3 4",
      output: "3 2",
      explanation: "Nothing overlaps. The zero-length session [5,5] is still a visit, contributing 0 seconds.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, sessions):
    # sessions: list of (start, end) tuples
    # Write your solution here
    return 0, 0


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    sessions = [(int(data[1 + 2 * i]), int(data[2 + 2 * i])) for i in range(n)]
    visits, total = solve(n, sessions)
    print(visits, total)


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// sessions: array of [start, end]; return [visits, totalSeconds]
function solve(n, sessions) {
  // Write your solution here
  return [0, 0];
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const sessions = [];
  for (let i = 0; i < n; i++) sessions.push([nextInt(), nextInt()]);
  const [visits, total] = solve(n, sessions);
  console.log(visits + " " + total);
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// returns {visits, totalSeconds}
pair<long long, long long> solve(int n, vector<pair<long long, long long>>& sessions) {
    // Write your solution here
    return {0, 0};
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    cin >> n;
    vector<pair<long long, long long>> sessions(n);
    for (auto& s : sessions) cin >> s.first >> s.second;
    auto [visits, total] = solve(n, sessions);
    cout << visits << " " << total << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // sessions[i] = {start, end}; return {visits, totalSeconds}
    static long[] solve(int n, long[][] sessions) {
        // Write your solution here
        return new long[] {0, 0};
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        long[][] sessions = new long[n][2];
        for (int i = 0; i < n; i++) {
            sessions[i][0] = in.nextLong();
            sessions[i][1] = in.nextLong();
        }
        long[] res = solve(n, sessions);
        System.out.println(res[0] + " " + res[1]);
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n log n)",
    space: "O(n)",
    approach:
      "Sort sessions by start. Sweep while keeping the current merged visit [curS, curE]: if the next start ≤ curE, extend curE = max(curE, end); otherwise close the visit (count it, add curE − curS) and start a new one. Sorting dominates.",
  },
  followUps: [
    "Why is sorting by start time enough — what invariant does the sweep maintain?",
    "Sessions now arrive in real time and slightly out of order. How would you maintain visits incrementally?",
    "If the sessions lived in a SQL table, how could you compute visits in the database (hint: window functions / gaps-and-islands)?",
    "Product wants gaps shorter than 30 minutes to still count as the same visit. What changes?",
  ],
  hints: [
    "If the sessions were sorted by start time, which sessions could possibly merge with the current visit?",
    "After sorting, sweep once, keeping the end of the current merged visit; a start that is ≤ that end extends it.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: [
    "1\n0 0\n",
    "1\n0 1000000000\n",
    "3\n1 10\n2 3\n4 5\n",
    "4\n1 2\n2 3\n3 4\n4 5\n",
    "3\n7 7\n7 7\n7 7\n",
  ],
  randomSizes: [8, 50, 1000, 30000],
  large: [
    200000,
    () => {
      // one giant chain of touching sessions in reverse order: a single visit of 10^9 seconds
      const n = 200000;
      const lines: string[] = [];
      for (let i = n - 1; i >= 0; i--) lines.push(`${i * 5000} ${i * 5000 + 5000}`);
      return `${n}\n${lines.join("\n")}\n`;
    },
  ],
  scaling: { sizes: [6250, 12500, 25000, 50000, 100000] },
});
