import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { gcd, randInt, type Rng } from "../rng";

/** Reduced fraction "p/q" (q ≥ 1); 0/0 is reported as "0/1". */
function frac(num: number, den: number): string {
  if (den === 0 || num === 0) return "0/1";
  const g = gcd(num, den);
  return `${num / g}/${den / g}`;
}

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const truth = t.ints(n);
  const pred = t.ints(n);
  const tp = new Array<number>(k).fill(0);
  const predicted = new Array<number>(k).fill(0);
  const actual = new Array<number>(k).fill(0);
  let correct = 0;
  for (let i = 0; i < n; i++) {
    actual[truth[i]]++;
    predicted[pred[i]]++;
    if (truth[i] === pred[i]) {
      tp[truth[i]]++;
      correct++;
    }
  }
  const lines = [frac(correct, n)];
  for (let c = 0; c < k; c++) {
    const fp = predicted[c] - tp[c];
    const fn = actual[c] - tp[c];
    lines.push(`${c} ${frac(tp[c], predicted[c])} ${frac(tp[c], actual[c])} ${frac(2 * tp[c], 2 * tp[c] + fp + fn)}`);
  }
  return lines.join("\n");
}

function generate(rng: Rng, n: number): string {
  const small = n <= 8;
  const k = randInt(rng, 1, small ? 3 : Math.min(1000, Math.max(2, randInt(rng, 2, 12))));
  // a model that is right with probability `skill`, otherwise guesses (often a "popular" class)
  const skill = rng();
  const popular = randInt(rng, 0, k - 1);
  const truth = Array.from({ length: n }, () => randInt(rng, 0, k - 1));
  const pred = truth.map((y) => (rng() < skill ? y : rng() < 0.5 ? popular : randInt(rng, 0, k - 1)));
  return `${n} ${k}\n${truth.join(" ")}\n${pred.join(" ")}\n`;
}

export default defineCoding({
  id: "code-classifier-metrics",
  title: "Classifier Report Card",
  difficulty: 2,
  topics: ["counting", "hashing", "math"],
  tags: ["ml", "statistics", "arrays", "math", "hashing"],
  statement: `
Before a new intent classifier ships, your team wants an exact evaluation report. The model assigns each of \`n\`
support tickets one of \`k\` classes numbered \`0\` to \`k − 1\`. You are given the true class \`y_i\` and the predicted
class \`p_i\` of every ticket.

For each class \`c\`:

- a **true positive** is a ticket with \`y_i = c\` and \`p_i = c\`; a **false positive** has \`p_i = c\` but \`y_i ≠ c\`;
  a **false negative** has \`y_i = c\` but \`p_i ≠ c\`.
- **precision** = TP / (TP + FP), **recall** = TP / (TP + FN), and **F1** = 2·precision·recall / (precision + recall).

Report the overall **accuracy** (the fraction of tickets with \`p_i = y_i\`) and, for every class, its precision,
recall and F1. Every value is printed as a **reduced fraction** \`a/b\` (\`b ≥ 1\`, even when \`b = 1\`, e.g. \`1/1\`).
Whenever a value would be 0 or its denominator is 0 (for example a class that is never predicted has no
precision), print \`0/1\`.
`,
  inputFormat: `
The first line contains two integers \`n\` and \`k\`.
The second line contains \`n\` integers \`y_1 … y_n\` — the true classes.
The third line contains \`n\` integers \`p_1 … p_n\` — the predicted classes.
`,
  outputFormat: `
Print \`k + 1\` lines. The first line is the accuracy. Then, for each class \`c\` from \`0\` to \`k − 1\`, print a line
\`c precision recall f1\`.
`,
  constraints: ["1 ≤ n ≤ 2·10^5", "1 ≤ k ≤ 1000", "0 ≤ y_i, p_i ≤ k − 1"],
  examples: [
    {
      input: "8 3\n0 1 2 2 1 0 2 1\n0 2 2 1 1 0 2 2",
      output: "5/8\n0 1/1 1/1 1/1\n1 1/2 1/3 2/5\n2 1/2 2/3 4/7",
      explanation:
        "5 of 8 predictions are right. Class 1 has TP = 1, FP = 1 (ticket 4 was class 2) and FN = 2, so precision 1/2, recall 1/3 and F1 = 2·(1/2)(1/3)/(1/2 + 1/3) = 2/5. Class 2 has TP = 2, FP = 2, FN = 1.",
    },
    {
      input: "4 3\n0 0 1 1\n0 1 1 1",
      output: "3/4\n0 1/1 1/2 2/3\n1 2/3 1/1 4/5\n2 0/1 0/1 0/1",
      explanation:
        "Class 2 never appears and is never predicted, so all its values are 0/1. Class 0 is predicted once (correctly) but missed once: precision 1/1, recall 1/2, F1 2/3.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, k, truth, pred):
    # return the k + 1 output lines as strings
    # Write your solution here
    return []


def main():
    data = sys.stdin.read().split()
    n, k = int(data[0]), int(data[1])
    truth = list(map(int, data[2:2 + n]))
    pred = list(map(int, data[2 + n:2 + 2 * n]))
    print("\n".join(solve(n, k, truth, pred)))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// return the k + 1 output lines as strings
function solve(n, k, truth, pred) {
  // Write your solution here
  return [];
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const k = nextInt();
  const truth = [];
  for (let i = 0; i < n; i++) truth.push(nextInt());
  const pred = [];
  for (let i = 0; i < n; i++) pred.push(nextInt());
  console.log(solve(n, k, truth, pred).join("\n"));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// return the k + 1 output lines
vector<string> solve(int n, int k, const vector<int>& truth, const vector<int>& pred) {
    // Write your solution here
    return {};
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, k;
    cin >> n >> k;
    vector<int> truth(n), pred(n);
    for (auto& y : truth) cin >> y;
    for (auto& p : pred) cin >> p;
    vector<string> lines = solve(n, k, truth, pred);
    string out;
    for (size_t i = 0; i < lines.size(); i++) {
        if (i) out += '\n';
        out += lines[i];
    }
    cout << out << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // return the k + 1 output lines
    static List<String> solve(int n, int k, int[] truth, int[] pred) {
        // Write your solution here
        return new ArrayList<>();
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int k = in.nextInt();
        int[] truth = new int[n];
        for (int i = 0; i < n; i++) truth[i] = in.nextInt();
        int[] pred = new int[n];
        for (int i = 0; i < n; i++) pred[i] = in.nextInt();
        System.out.println(String.join("\n", solve(n, k, truth, pred)));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(k)",
    approach:
      "One pass fills three count arrays per class: how often it is the true class, how often it is predicted, and how often both (TP). Then FP = predicted − TP and FN = actual − TP. F1 simplifies to 2TP / (2TP + FP + FN), so every value is a ratio of integers reduced with a gcd — no floating point anywhere.",
  },
  followUps: [
    "How would you compute macro- and micro-averaged F1 from these counts, and when do they disagree?",
    "Why is accuracy misleading when one class dominates the tickets?",
    "The predictions arrive as a stream too large for memory. What state do you keep?",
    "How would you report these metrics with confidence intervals for a small test set?",
  ],
  hints: [
    "You never need the pairs themselves — per class, count how often it is the true class, the predicted class, and both.",
    "False positives and false negatives follow from those three counts; F1 can be written using TP, FP and FN only.",
    "Reduce each fraction with a gcd and handle zero denominators (and zero numerators) before dividing.",
  ],
  timeLimitMs: 2000,
  reference,
  generate,
  edgeCases: [
    "1 1\n0\n0\n",
    "3 2\n0 0 0\n1 1 1\n",
    "5 4\n3 3 3 3 3\n3 3 3 3 3\n",
    "6 3\n0 1 2 0 1 2\n1 2 0 1 2 0\n",
    "4 5\n4 0 4 0\n4 4 0 0\n",
  ],
  randomSizes: [7, 30, 500, 5000],
  large: [
    200000,
    (rng) => {
      // many classes, mostly-correct model
      const n = 200000;
      const k = 1000;
      const truth = Array.from({ length: n }, () => randInt(rng, 0, k - 1));
      const pred = truth.map((y) => (rng() < 0.8 ? y : randInt(rng, 0, k - 1)));
      return `${n} ${k}\n${truth.join(" ")}\n${pred.join(" ")}\n`;
    },
  ],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => {
      const k = 10;
      const truth = Array.from({ length: n }, () => randInt(rng, 0, k - 1));
      const pred = truth.map((y) => (rng() < 0.7 ? y : randInt(rng, 0, k - 1)));
      return `${n} ${k}\n${truth.join(" ")}\n${pred.join(" ")}\n`;
    },
  },
});
