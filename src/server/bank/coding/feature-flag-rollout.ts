import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, randomWord, type Rng } from "../rng";

const MOD = 1_000_000_007;
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function bucket(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % MOD;
  return h % 100;
}

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const q = t.int();
  const salt = t.str();
  const cnt = new Array<number>(101).fill(0);
  for (let i = 0; i < n; i++) cnt[bucket(`${salt}:${t.str()}`) + 1]++;
  for (let b = 1; b <= 100; b++) cnt[b] += cnt[b - 1];
  const out: number[] = [];
  for (let i = 0; i < q; i++) out.push(cnt[t.int()]);
  return out.join(" ");
}

function generate(rng: Rng, n: number): string {
  const q = n <= 8 ? randInt(rng, 1, 4) : n;
  const salt = randomWord(rng, 1, 12, ID_ALPHABET);
  const ids = Array.from({ length: n }, () => randomWord(rng, 1, n <= 8 ? 3 : 12, ID_ALPHABET));
  const ps = Array.from({ length: q }, () => (rng() < 0.1 ? (rng() < 0.5 ? 0 : 100) : randInt(rng, 0, 100)));
  return `${n} ${q} ${salt}\n${ids.join(" ")}\n${ps.join(" ")}\n`;
}

export default defineCoding({
  id: "code-feature-flag-rollout",
  title: "Feature Flag Rollout Buckets",
  difficulty: 2,
  topics: ["hashing", "prefix-sum", "strings"],
  tags: ["hashing", "prefix-sum", "strings", "backend", "devops", "testing"],
  statement: `
A feature-flag service rolls features out by percentage. Every user gets a stable **bucket** from
0 to 99, computed by hashing the flag's salt together with the user ID:

\`\`\`
key = salt + ":" + userId
h = 0
for each character c of key:
    h = (h * 31 + ascii(c)) mod 1000000007
bucket = h mod 100
\`\`\`

At rollout percentage \`p\`, a user sees the feature **iff \`bucket < p\`** (so \`p = 0\` enables no one
and \`p = 100\` enables everyone).

Given \`n\` user IDs and \`q\` candidate rollout percentages, report for each percentage how many users
would see the feature. Implement the hash exactly as specified.
`,
  inputFormat: `
The first line contains \`n q salt\`.
The second line contains \`n\` user IDs.
The third line contains \`q\` integers — the rollout percentages.
`,
  outputFormat: "Print `q` integers on one line separated by spaces: the number of enabled users for each percentage, in input order.",
  constraints: [
    "1 ≤ n, q ≤ 10^5",
    "User IDs and the salt have 1 to 12 characters from `a–z` and `0–9`; IDs may repeat (count each occurrence)",
    "0 ≤ p ≤ 100",
    "h · 31 overflows 32-bit integers — use 64-bit arithmetic",
  ],
  examples: [
    {
      input: "4 4 beta\nalice bob carol dave\n0 10 85 100",
      output: "0 1 3 4",
      explanation: "The buckets are alice → 2, bob → 84, carol → 71, dave → 97.",
    },
    {
      input: "4 3 darkmode\nalice bob carol dave\n50 53 100",
      output: "1 2 4",
      explanation: "A different salt reshuffles users: alice → 84, bob → 47, carol → 53, dave → 52. Only buckets strictly below p count.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(salt, user_ids, percentages):
    # Write your solution here
    return [0] * len(percentages)


def main():
    data = sys.stdin.read().split()
    n, q, salt = int(data[0]), int(data[1]), data[2]
    user_ids = data[3:3 + n]
    percentages = list(map(int, data[3 + n:3 + n + q]))
    print(" ".join(map(str, solve(salt, user_ids, percentages))))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(salt, userIds, percentages) {
  // Write your solution here
  return percentages.map(() => 0);
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const q = nextInt();
  const salt = next();
  const userIds = [];
  for (let i = 0; i < n; i++) userIds.push(next());
  const percentages = [];
  for (let i = 0; i < q; i++) percentages.push(nextInt());
  console.log(solve(salt, userIds, percentages).join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

vector<long long> solve(const string& salt, const vector<string>& userIds, const vector<int>& percentages) {
    // Write your solution here
    return vector<long long>(percentages.size(), 0);
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, q;
    string salt;
    cin >> n >> q >> salt;
    vector<string> userIds(n);
    for (auto& s : userIds) cin >> s;
    vector<int> percentages(q);
    for (auto& p : percentages) cin >> p;
    vector<long long> res = solve(salt, userIds, percentages);
    for (size_t i = 0; i < res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static long[] solve(String salt, String[] userIds, int[] percentages) {
        // Write your solution here
        return new long[percentages.length];
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int q = in.nextInt();
        String salt = in.next();
        String[] userIds = new String[n];
        for (int i = 0; i < n; i++) userIds[i] = in.next();
        int[] percentages = new int[q];
        for (int i = 0; i < q; i++) percentages[i] = in.nextInt();
        long[] res = solve(salt, userIds, percentages);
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
    space: "O(1) beyond the input (101 counters)",
    approach:
      "Hash every user once (O(total ID length)) and count users per bucket. Prefix-sum the 100 bucket counts so that enabled(p) = number of users with bucket < p is a single lookup. Total O(n·L + q + 100) instead of O(n·q).",
  },
  followUps: [
    "Why does the hash include the flag's salt instead of only the user ID? What goes wrong across many flags otherwise?",
    "Ramping from 10% to 20% must never turn the feature off for someone who already has it. Does this scheme guarantee that, and why?",
    "Is h mod 100 of this polynomial hash uniformly distributed? What would you use in production?",
    "How would you add targeting rules (e.g. only users in India, or an allow-list) on top of percentage rollout?",
  ],
  hints: [
    "Answering each query by scanning all users is O(n·q). The bucket of a user does not depend on p.",
    "There are only 100 possible buckets — count users per bucket once.",
    "A prefix sum over bucket counts answers “how many buckets are < p” in O(1). Watch the overflow in h·31.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: [
    "1 3 x\na\n0 100 50\n",
    "3 2 flag\nsame same same\n100 0\n",
    "2 2 zzzzzzzzzzzz\nzzzzzzzzzzzz 999999999999\n1 99\n",
  ],
  randomSizes: [5, 8, 100, 2000, 20000],
  large: [100000],
  scaling: { sizes: [6250, 12500, 25000, 50000, 100000] },
});
