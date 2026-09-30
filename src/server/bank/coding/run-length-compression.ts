import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function compress(s: string): string {
  const parts: string[] = [];
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (j < s.length && s[j] === s[i]) j++;
    parts.push(s[i], String(j - i));
    i = j;
  }
  const c = parts.join("");
  return c.length < s.length ? c : s;
}

function reference(input: string): string {
  return compress(Tokens.of(input).str());
}

function generate(rng: Rng, n: number): string {
  const alphabet = n <= 8 ? "ab" : "abcdefghijklmnopqrstuvwxyz".slice(0, randInt(rng, 2, 26));
  const maxRun = pickRunLength(rng, n);
  const chunks: string[] = [];
  let len = 0;
  let prev = "";
  while (len < n) {
    let ch = alphabet[randInt(rng, 0, alphabet.length - 1)];
    if (ch === prev && alphabet.length > 1) ch = alphabet[(alphabet.indexOf(ch) + 1) % alphabet.length];
    const run = Math.min(n - len, randInt(rng, 1, maxRun));
    chunks.push(ch.repeat(run));
    len += run;
    prev = ch;
  }
  return `${chunks.join("")}\n`;
}

function pickRunLength(rng: Rng, n: number): number {
  const r = rng();
  if (n <= 8) return 4;
  if (r < 0.3) return 2; // mostly short runs → compression often not worth it
  if (r < 0.7) return 12;
  return Math.max(2, Math.min(n, 2000));
}

export default defineCoding({
  id: "code-run-length-compression",
  title: "Run-Length Log Compression",
  difficulty: 1,
  topics: ["strings", "two-pointers"],
  tags: ["strings", "two-pointers", "logging", "backend", "data"],
  statement: `
A telemetry agent compresses status strings before shipping them to the log collector. It replaces
every **maximal run** of the same character \`c\` repeated \`k\` times with \`c\` followed by the decimal
number \`k\` — always, even when \`k = 1\`. For example \`aaabcc\` becomes \`a3b1c2\`.

Compression only pays off sometimes, so the agent sends the compressed form **only if it is strictly
shorter** than the original; otherwise it sends the original string unchanged.

Print what the agent sends.
`,
  inputFormat: "A single line containing the string `s`.",
  outputFormat: "Print the compressed string if it is strictly shorter than `s`, otherwise print `s`.",
  constraints: ["1 ≤ |s| ≤ 2·10^5", "`s` consists of lowercase English letters"],
  examples: [
    {
      input: "aaabccddddd",
      output: "a3b1c2d5",
      explanation: "The compressed form has 8 characters, the original 11.",
    },
    {
      input: "aabb",
      output: "aabb",
      explanation: "`a2b2` has the same length as the original, which is not strictly shorter.",
    },
    {
      input: "zzzzzzzzzzzzq",
      output: "z12q1",
      explanation: "Run lengths can have several digits.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(s):
    # Write your solution here
    return s


def main():
    s = sys.stdin.read().split()[0]
    print(solve(s))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(s) {
  // Write your solution here
  return s;
}

function main() {
  ${JS_READ_TOKENS}
  const s = next();
  console.log(solve(s));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

string solve(const string& s) {
    // Write your solution here
    return s;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    string s;
    cin >> s;
    cout << solve(s) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static String solve(String s) {
        // Write your solution here
        return s;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        String s = in.next();
        System.out.println(solve(s));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n)",
    approach:
      "Walk the string with two pointers: i marks the start of a run, j advances while s[j] == s[i]; append s[i] and (j − i) to a builder, then set i = j. Compare lengths at the end. Use a string builder / list join rather than repeated concatenation.",
  },
  followUps: [
    "How would you decompress it — and what breaks if the original text may itself contain digits?",
    "Why can repeated string concatenation inside a loop become quadratic in some languages, and how did you avoid it?",
    "When is run-length encoding a poor choice for logs, and what would you use instead?",
    "How would you compress a multi-gigabyte log file as a stream, without holding it in memory?",
  ],
  hints: [
    "Process the string run by run: find where the current run of equal characters ends.",
    "Append the character and the run length to a list/builder, then join once at the end and compare lengths.",
  ],
  timeLimitMs: 2000,
  reference,
  generate,
  edgeCases: ["a\n", "aa\n", "aaa\n", "aaaaaaaaaab\n", "abbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbc\n"],
  randomSizes: [8, 200, 3000, 50000],
  large: [(rng) => generate(rng, 200000), () => `${"q".repeat(200000)}\n`, (rng) => {
    let s = "";
    for (let i = 0; i < 100000; i++) s += randInt(rng, 0, 1) ? "xy" : "yx";
    return `${s}\n`;
  }],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => {
      const chunks: string[] = [];
      let len = 0;
      let k = 0;
      while (len < n) {
        const run = Math.min(n - len, randInt(rng, 1, 6));
        chunks.push((k++ % 2 === 0 ? "m" : "n").repeat(run));
        len += run;
      }
      return `${chunks.join("")}\n`;
    },
  },
});
