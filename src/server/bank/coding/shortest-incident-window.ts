import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, shuffled, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const events = t.ints(n);
  const need = new Map<number, number>();
  for (let i = 0; i < k; i++) need.set(t.int(), 0);
  let have = 0;
  let best = Infinity;
  let left = 0;
  for (let right = 0; right < n; right++) {
    const c = need.get(events[right]);
    if (c !== undefined) {
      if (c === 0) have++;
      need.set(events[right], c + 1);
    }
    while (have === k) {
      best = Math.min(best, right - left + 1);
      const lc = need.get(events[left]);
      if (lc !== undefined) {
        if (lc === 1) have--;
        need.set(events[left], lc - 1);
      }
      left++;
    }
  }
  return best === Infinity ? "-1" : String(best);
}

function codePool(rng: Rng, size: number): number[] {
  const s = new Set<number>();
  while (s.size < size) s.add(randInt(rng, 1, size <= 8 ? 9 : 1_000_000_000));
  return [...s];
}

function generate(rng: Rng, n: number): string {
  const small = n <= 8;
  const pool = codePool(rng, small ? randInt(rng, 1, 4) : randInt(rng, 2, Math.max(2, Math.min(5000, Math.floor(n / 3)))));
  const events = Array.from({ length: n }, () => pool[randInt(rng, 0, pool.length - 1)]);
  const k = randInt(rng, 1, Math.min(n, pool.length, small ? 3 : 30));
  const required = shuffled(rng, pool).slice(0, k);
  if (rng() < 0.15) required[0] = 1_000_000_000 - randInt(rng, 0, 5); // probably absent
  return `${n} ${new Set(required).size}\n${events.join(" ")}\n${[...new Set(required)].join(" ")}\n`;
}

/** Required code `rare` occurs only in the last few events: every window start must scan to the end. */
function rareAtEnd(rng: Rng, n: number, k: number): string {
  const events = Array.from({ length: n }, () => randInt(rng, 1, k - 1));
  events[n - 1] = k;
  events[n - 1 - Math.min(n - 1, 5)] = k;
  const required = Array.from({ length: k }, (_, i) => i + 1);
  return `${n} ${k}\n${events.join(" ")}\n${required.join(" ")}\n`;
}

export default defineCoding({
  id: "code-shortest-incident-window",
  title: "Shortest Incident Window",
  difficulty: 4,
  topics: ["sliding-window", "two-pointers", "hashing"],
  tags: ["sliding-window", "two-pointers", "hashing", "logging", "backend", "devops"],
  statement: `
During an incident review, an engineer has a log of \`n\` events, each identified by an integer error
code. The postmortem needs the **shortest contiguous stretch of the log that contains every one of \`k\`
given error codes at least once** — the tightest window in which the whole failure cascade happened.

Print the length (number of events) of that stretch, or \`-1\` if no stretch contains all the codes.
`,
  inputFormat: `
The first line contains two integers \`n k\`.
The second line contains \`n\` integers — the event codes in log order.
The third line contains \`k\` distinct integers — the required codes.
`,
  outputFormat: "Print a single integer — the minimum window length, or `-1`.",
  constraints: ["1 ≤ k ≤ n ≤ 2·10^5", "1 ≤ code ≤ 10^9"],
  examples: [
    {
      input: "8 3\n7 1 5 2 7 3 1 2\n1 2 3",
      output: "3",
      explanation: "The last three events 3 1 2 contain every required code; 2 7 3 1 (length 4) also works but is longer.",
    },
    {
      input: "4 2\n1 1 1 1\n1 2",
      output: "-1",
      explanation: "Code 2 never occurs.",
    },
    {
      input: "6 2\n4 9 9 9 9 4\n9 4",
      output: "2",
      explanation: "Both the first two and the last two events work.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(events, required):
    # Write your solution here
    return -1


def main():
    data = sys.stdin.read().split()
    n, k = int(data[0]), int(data[1])
    events = list(map(int, data[2:2 + n]))
    required = list(map(int, data[2 + n:2 + n + k]))
    print(solve(events, required))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(events, required) {
  // Write your solution here
  return -1;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const k = nextInt();
  const events = [];
  for (let i = 0; i < n; i++) events.push(nextInt());
  const required = [];
  for (let i = 0; i < k; i++) required.push(nextInt());
  console.log(String(solve(events, required)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

int solve(const vector<long long>& events, const vector<long long>& required) {
    // Write your solution here
    return -1;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, k;
    cin >> n >> k;
    vector<long long> events(n), required(k);
    for (auto& x : events) cin >> x;
    for (auto& x : required) cin >> x;
    cout << solve(events, required) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static int solve(long[] events, long[] required) {
        // Write your solution here
        return -1;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int k = in.nextInt();
        long[] events = new long[n];
        for (int i = 0; i < n; i++) events[i] = in.nextLong();
        long[] required = new long[k];
        for (int i = 0; i < k; i++) required[i] = in.nextLong();
        System.out.println(solve(events, required));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(k)",
    approach:
      "Variable-size sliding window. Keep counts of required codes inside [left, right] and the number of distinct required codes present. Extend right; whenever all k are present, record the length and shrink from the left until one is missing. Each pointer moves at most n times — O(n) with a hash map.",
  },
  followUps: [
    "Each pointer only moves forward. Walk me through why that makes the algorithm O(n) overall.",
    "What if a code must appear a certain number of times (e.g. code 500 at least three times)?",
    "The log is a live stream too big to store. Can you still report the best window seen so far?",
    "How would you return every minimal window rather than only the length?",
  ],
  hints: [
    "For a fixed right end, if [left, right] contains every code, so does any larger window ending at right.",
    "Grow the window on the right until it covers all codes, then shrink from the left while it still does.",
    "Track counts only for required codes, plus how many distinct required codes are currently covered.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1 1\n5\n5\n", "1 1\n5\n6\n", "3 3\n3 2 1\n1 2 3\n", "5 1\n2 2 7 2 2\n7\n", "7 2\n1 2 2 2 2 2 1\n1 2\n"],
  randomSizes: [8, 60, 2000, 30000],
  large: [(rng) => rareAtEnd(rng, 200000, 50), 200000],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => rareAtEnd(rng, n, 20),
  },
});
