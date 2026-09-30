import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { pick, randInt, randomWord, shuffled, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const counts = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const s = t.str();
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  let best = "";
  let bestCount = -1;
  for (const [label, c] of counts) {
    if (c > bestCount || (c === bestCount && label < best)) {
      best = label;
      bestCount = c;
    }
  }
  return best;
}

function generate(rng: Rng, n: number): string {
  const small = n <= 40;
  const poolSize = randInt(rng, 1, Math.max(1, Math.min(n, small ? 4 : 8 + Math.floor(n / 20))));
  const pool = Array.from({ length: poolSize }, () => (small ? randomWord(rng, 1, 2, "abc") : randomWord(rng, 3, 10)));
  const labels = Array.from({ length: n }, () => pick(rng, pool));
  return `${n}\n${labels.join(" ")}\n`;
}

export default defineCoding({
  id: "code-majority-label",
  title: "Majority Label Vote",
  difficulty: 1,
  topics: ["hashing", "strings", "counting"],
  tags: ["hashing", "strings", "arrays", "ml", "nlp", "data"],
  statement: `
An annotation pipeline collects labels for the same piece of content from many reviewers and models
(for example \`positive\`, \`negative\`, \`neutral\`). Before the item is written to the training set,
the pipeline keeps the **majority label**: the label with the most votes.

Given all the votes, print the winning label. If several labels share the highest vote count, print
the one that is **lexicographically smallest** (dictionary order), so the pipeline is deterministic.
`,
  inputFormat: `
The first line contains an integer \`n\` — the number of votes.
The second line contains \`n\` labels separated by spaces.
`,
  outputFormat: "Print the winning label.",
  constraints: [
    "1 ≤ n ≤ 2·10^5",
    "Each label consists of 1 to 10 lowercase English letters",
  ],
  examples: [
    {
      input: "7\npositive negative positive neutral negative positive neutral",
      output: "positive",
      explanation: "`positive` has 3 votes, `negative` and `neutral` have 2 each.",
    },
    {
      input: "4\nspam ham ham spam",
      output: "ham",
      explanation: "`ham` and `spam` are tied with 2 votes; `ham` comes first in dictionary order.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(n, labels):
    # Write your solution here
    return ""


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    labels = data[1:1 + n]
    print(solve(n, labels))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(n, labels) {
  // Write your solution here
  return "";
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const labels = [];
  for (let i = 0; i < n; i++) labels.push(next());
  console.log(solve(n, labels));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

string solve(int n, const vector<string>& labels) {
    // Write your solution here
    return "";
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n;
    cin >> n;
    vector<string> labels(n);
    for (auto& s : labels) cin >> s;
    cout << solve(n, labels) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static String solve(int n, String[] labels) {
        // Write your solution here
        return "";
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        String[] labels = new String[n];
        for (int i = 0; i < n; i++) labels[i] = in.next();
        System.out.println(solve(n, labels));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(k) for k distinct labels",
    approach:
      "One pass with a hash map from label to count, then one pass over the map keeping the best (count, label) pair — higher count wins, equal counts keep the smaller label. Linear in the total input length.",
  },
  followUps: [
    "If the votes arrived as a stream too large to keep, how could you find a label that has a strict majority (more than n/2) in O(1) extra space?",
    "Some annotators are more reliable than others. How would you change the aggregation to weight their votes?",
    "Your tie-break is dictionary order. What are the downsides of that for a real labeling pipeline, and what might you do instead?",
    "If the votes were spread across many machines, how would you combine partial counts?",
  ],
  hints: [
    "You only need to know how many times each label occurs.",
    "A hash map from label to count gives O(1) updates; afterwards scan the map once.",
    "When two counts are equal, compare the labels as strings to break the tie.",
  ],
  timeLimitMs: 2000,
  reference,
  generate,
  edgeCases: [
    "1\nx\n",
    "5\ndelta alpha echo charlie bravo\n",
    "6\nb a c c a b\n",
    "4\nab a ab a\n",
    "3\nzzzzzzzzzz zzzzzzzzzz a\n",
    "5\nq q q q q\n",
  ],
  randomSizes: [8, 15, 40, 300, 5000],
  large: [
    200000,
    (rng) => {
      // exact tie between two labels that differ only in the last letter
      const n = 200000;
      const labels = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? "labelb" : "labela"));
      return `${n}\n${shuffled(rng, labels).join(" ")}\n`;
    },
  ],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => {
      const pool = Array.from({ length: Math.max(1, Math.floor(n / 10)) }, () => randomWord(rng, 6, 10));
      const labels = Array.from({ length: n }, () => pick(rng, pool));
      return `${n}\n${labels.join(" ")}\n`;
    },
  },
});
