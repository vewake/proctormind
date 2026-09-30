import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

const OPEN = "([{";
const CLOSE = ")]}";

function balanced(s: string): boolean {
  const stack: string[] = [];
  for (const ch of s) {
    const o = OPEN.indexOf(ch);
    if (o >= 0) stack.push(CLOSE[o]);
    else if (stack.pop() !== ch) return false;
  }
  return stack.length === 0;
}

function reference(input: string): string {
  const t = Tokens.of(input);
  const k = t.int();
  const out: string[] = [];
  for (let i = 0; i < k; i++) out.push(balanced(t.str()) ? "YES" : "NO");
  return out.join(" ");
}

/** Random balanced string of even length len, optionally corrupted. */
function bracketString(rng: Rng, len: number, corrupt: boolean): string {
  const chars: string[] = [];
  const stack: string[] = [];
  const half = Math.max(1, Math.floor(len / 2));
  let opened = 0;
  while (chars.length < half * 2) {
    const canOpen = opened < half;
    if (canOpen && (stack.length === 0 || rng() < 0.55)) {
      const o = randInt(rng, 0, 2);
      chars.push(OPEN[o]);
      stack.push(CLOSE[o]);
      opened++;
    } else {
      chars.push(stack.pop() as string);
    }
  }
  if (corrupt) {
    const i = randInt(rng, 0, chars.length - 1);
    const kind = randInt(rng, 0, 2);
    if (kind === 0) chars[i] = "([{)]}"[randInt(rng, 0, 5)];
    else if (kind === 1) chars.splice(i, 1);
    else [chars[0], chars[chars.length - 1]] = [chars[chars.length - 1], chars[0]];
  }
  return chars.length ? chars.join("") : "(";
}

function generate(rng: Rng, n: number): string {
  // n ≈ total length; a handful of strings for small n, more for large n
  const strings: string[] = [];
  let budget = Math.max(1, n);
  const maxK = n <= 8 ? 3 : Math.min(10000, Math.max(1, Math.floor(n / 20)));
  while (budget > 0 && strings.length < maxK) {
    const len = Math.min(budget, randInt(rng, 1, Math.max(1, Math.min(budget, n <= 8 ? 8 : Math.ceil((2 * n) / maxK)))));
    strings.push(n <= 8 && rng() < 0.3 ? randomRaw(rng, len) : bracketString(rng, len, rng() < 0.5));
    budget -= len;
  }
  return `${strings.length}\n${strings.join("\n")}\n`;
}

function randomRaw(rng: Rng, len: number): string {
  let s = "";
  for (let i = 0; i < Math.max(1, len); i++) s += "()[]{}"[randInt(rng, 0, 5)];
  return s;
}

export default defineCoding({
  id: "code-balanced-brackets",
  title: "Validate Template Brackets",
  difficulty: 1,
  topics: ["stack", "strings"],
  tags: ["stack", "strings", "data-structures", "frontend", "javascript"],
  statement: `
A front-end templating engine refuses to render a template whose brackets don't match. The linter has
already stripped everything except the bracket characters \`(\`, \`)\`, \`[\`, \`]\`, \`{\` and \`}\`.

A bracket string is **balanced** if every opening bracket is closed by the same type of bracket, in
the correct order, and every closing bracket has a matching opening bracket before it.

For each of the \`k\` bracket strings, print \`YES\` if it is balanced and \`NO\` otherwise.
`,
  inputFormat: `
The first line contains an integer \`k\` — the number of strings.
Each of the next \`k\` lines contains one non-empty string made only of the characters \`()[]{}\`.
`,
  outputFormat: "Print `k` words (`YES` or `NO`) on one line, separated by single spaces, in input order.",
  constraints: ["1 ≤ k ≤ 10^4", "Each string has length ≥ 1", "The total length of all strings is at most 2·10^5"],
  examples: [
    {
      input: "3\n([]{})\n([)]\n((",
      output: "YES NO NO",
      explanation: "In `([)]` the `[` is closed by `)`; in `((` nothing is closed.",
    },
    {
      input: "2\n{[()()]}\n)(",
      output: "YES NO",
      explanation: "`)(` starts with a closing bracket that has nothing to match.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(strings):
    # Write your solution here
    return ["NO"] * len(strings)


def main():
    data = sys.stdin.read().split()
    k = int(data[0])
    strings = data[1:1 + k]
    print(" ".join(solve(strings)))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(strings) {
  // Write your solution here
  return strings.map(() => "NO");
}

function main() {
  ${JS_READ_TOKENS}
  const k = nextInt();
  const strings = [];
  for (let i = 0; i < k; i++) strings.push(next());
  console.log(solve(strings).join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

vector<string> solve(const vector<string>& strings) {
    // Write your solution here
    return vector<string>(strings.size(), "NO");
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int k;
    cin >> k;
    vector<string> strings(k);
    for (auto& s : strings) cin >> s;
    vector<string> res = solve(strings);
    for (size_t i = 0; i < res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static String[] solve(String[] strings) {
        // Write your solution here
        String[] res = new String[strings.length];
        Arrays.fill(res, "NO");
        return res;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int k = in.nextInt();
        String[] strings = new String[k];
        for (int i = 0; i < k; i++) strings[i] = in.next();
        System.out.println(String.join(" ", solve(strings)));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n)",
    approach:
      "Scan each string with a stack: push the expected closing bracket for every opener; on a closer, pop and compare. The string is balanced iff every pop matches and the stack ends empty. Linear in the total length.",
  },
  followUps: [
    "How would you report the position of the first error so the template author can fix it quickly?",
    "What changes if brackets inside quoted strings (e.g. \"a)b\") should be ignored?",
    "With only one bracket type, can you do it in O(1) extra space? Why doesn't that trick work for three types?",
    "A recursive-descent parser would also detect this. What happens on a template nested 100,000 levels deep?",
  ],
  hints: [
    "The most recently opened bracket must be the first one to close.",
    "A stack of expected closing brackets makes each check O(1); don't forget to check the stack is empty at the end.",
  ],
  timeLimitMs: 2000,
  reference,
  generate,
  edgeCases: [
    "1\n(\n",
    "1\n)\n",
    "1\n()\n",
    "4\n{}\n}{\n[(])\n(((())))\n",
    "3\n([{}])\n([{}]\n([{}]))\n",
  ],
  randomSizes: [8, 40, 400, 5000],
  large: [
    () => {
      // one deeply nested balanced string of length 2·10^5
      const d = 100000;
      return `1\n${"([{".repeat(Math.floor(d / 3))}${"(".repeat(d % 3)}${")".repeat(d % 3)}${"}])".repeat(Math.floor(d / 3))}\n`;
    },
    (rng) => {
      // 10^4 strings of length 20, half corrupted
      const k = 10000;
      const s = Array.from({ length: k }, () => bracketString(rng, 20, rng() < 0.5));
      return `${k}\n${s.join("\n")}\n`;
    },
  ],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => `1\n${bracketString(rng, n, false)}\n`,
  },
});
