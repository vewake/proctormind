import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, randomWord, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const a = t.str();
  const b = t.str();
  const m = b.length;
  let prev = new Int32Array(m + 1);
  let cur = new Int32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const sub = prev[j - 1] + (ca === b.charCodeAt(j - 1) ? 0 : 1);
      cur[j] = Math.min(sub, prev[j] + 1, cur[j - 1] + 1);
    }
    [prev, cur] = [cur, prev];
  }
  return String(prev[m]);
}

function mutate(rng: Rng, s: string, edits: number, alphabet: string): string {
  const chars = s.split("");
  for (let e = 0; e < edits; e++) {
    const kind = randInt(rng, 0, 2);
    const pos = randInt(rng, 0, Math.max(0, chars.length - 1));
    const ch = alphabet[randInt(rng, 0, alphabet.length - 1)];
    if (kind === 0 && chars.length > 1) chars.splice(pos, 1);
    else if (kind === 1 && chars.length < 1000) chars.splice(pos, 0, ch);
    else chars[pos] = ch;
  }
  return chars.join("") || alphabet[0];
}

function generate(rng: Rng, n: number): string {
  const small = n <= 8;
  const alphabet = small ? "abc" : "abcdefghijklmnopqrstuvwxyz".slice(0, randInt(rng, 2, 26));
  const len = Math.max(1, Math.min(1000, small ? randInt(rng, 1, n) : n));
  const a = randomWord(rng, len, len, alphabet);
  const b =
    rng() < 0.5
      ? mutate(rng, a, randInt(rng, 0, Math.max(1, Math.floor(len / 4))), alphabet)
      : randomWord(rng, Math.max(1, Math.floor(len / 2)), len, alphabet);
  return rng() < 0.5 ? `${a}\n${b}\n` : `${b}\n${a}\n`;
}

export default defineCoding({
  id: "code-edit-distance",
  title: "Search Typo Distance",
  difficulty: 4,
  topics: ["dp", "strings"],
  tags: ["dp", "strings", "nlp", "search", "algorithms"],
  statement: `
A search box suggests corrections for misspelled queries by ranking dictionary words by how many
keystroke fixes separate them from what the user typed.

Given two words \`a\` and \`b\`, print the minimum number of single-character **insertions**,
**deletions** or **substitutions** needed to turn \`a\` into \`b\` (the Levenshtein distance).
`,
  inputFormat: `
The first line contains the word \`a\`.
The second line contains the word \`b\`.
`,
  outputFormat: "Print a single integer — the edit distance.",
  constraints: ["1 ≤ |a|, |b| ≤ 1000", "Both words consist of lowercase English letters"],
  examples: [
    {
      input: "kitten\nsitting",
      output: "3",
      explanation: "Substitute k→s, substitute e→i, insert g at the end.",
    },
    {
      input: "recieve\nreceive",
      output: "2",
      explanation: "The swapped “ie” needs two substitutions (a swap is not a single operation).",
    },
    {
      input: "flaw\nlawn",
      output: "2",
      explanation: "Delete the leading f and insert n at the end.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(a, b):
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    print(solve(data[0], data[1]))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(a, b) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const a = next();
  const b = next();
  console.log(String(solve(a, b)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

int solve(const string& a, const string& b) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    string a, b;
    cin >> a >> b;
    cout << solve(a, b) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static int solve(String a, String b) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        String a = in.next();
        String b = in.next();
        System.out.println(solve(a, b));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n^2)",
    space: "O(n)",
    approach:
      "DP over prefixes: D[i][j] = edit distance between a[:i] and b[:j]; D[i][j] = min(D[i−1][j] + 1, D[i][j−1] + 1, D[i−1][j−1] + [a_i ≠ b_j]) with D[i][0] = i, D[0][j] = j. O(|a|·|b|) time; keeping only two rows gives O(min(|a|, |b|)) memory.",
  },
  followUps: [
    "Your table is O(|a|·|b|) memory. How do you bring it down to O(min(|a|, |b|))?",
    "How would you also output the sequence of edits, not just their number?",
    "For spell-check you only care whether the distance is at most 2. How can you prune the table?",
    "Comparing the query to every dictionary word is too slow. How do search engines find close words quickly (BK-trees, n-gram or trie indexes)?",
  ],
  hints: [
    "Think about the last characters: either they match, or the last operation was an insert, delete or substitute.",
    "Let D[i][j] be the answer for the first i characters of a and the first j of b; express it via D[i−1][j], D[i][j−1] and D[i−1][j−1].",
    "Base cases: turning a prefix of length i into the empty string takes i deletions.",
  ],
  timeLimitMs: 4000,
  reference,
  generate,
  edgeCases: ["a\na\n", "a\nb\n", "abc\nabc\n", "z\nzzzzzzzzzz\n", "abcdef\nfedcba\n"],
  randomSizes: [5, 8, 60, 300],
  large: [
    (rng) => `${randomWord(rng, 1000, 1000, "ab")}\n${randomWord(rng, 1000, 1000, "ab")}\n`,
    (rng) => {
      const a = randomWord(rng, 1000, 1000);
      return `${a}\n${mutate(rng, a, 150, "abcdefghijklmnopqrstuvwxyz")}\n`;
    },
  ],
  scaling: {
    sizes: [125, 250, 500, 1000],
    generate: (rng, n) => `${randomWord(rng, n, n, "abcd")}\n${randomWord(rng, n, n, "abcd")}\n`,
  },
});
