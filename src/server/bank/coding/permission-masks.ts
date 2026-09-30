import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const q = t.int();
  const b = t.int();
  const size = 1 << b;
  const f = new Float64Array(size);
  for (let i = 0; i < n; i++) f[t.int()]++;
  // superset sums: f[mask] = number of users whose mask ⊇ mask
  for (let bit = 1; bit < size; bit <<= 1) {
    for (let mask = 0; mask < size; mask++) if (!(mask & bit)) f[mask] += f[mask | bit];
  }
  const out: number[] = [];
  for (let i = 0; i < q; i++) out.push(f[t.int()]);
  return out.join(" ");
}

function randomMask(rng: Rng, b: number, density: number): number {
  let m = 0;
  for (let j = 0; j < b; j++) if (rng() < density) m |= 1 << j;
  return m;
}

function masksInput(rng: Rng, n: number, q: number, b: number): string {
  const userDensity = 0.4 + rng() * 0.5;
  const queryDensity = 0.1 + rng() * 0.3;
  const users = Array.from({ length: n }, () => randomMask(rng, b, userDensity));
  const queries = Array.from({ length: q }, () => (rng() < 0.05 ? 0 : randomMask(rng, b, queryDensity)));
  return `${n} ${q} ${b}\n${users.join(" ")}\n${queries.join(" ")}\n`;
}

function generate(rng: Rng, n: number): string {
  if (n <= 8) return masksInput(rng, n, randInt(rng, 1, 4), randInt(rng, 1, 3));
  return masksInput(rng, n, n, randInt(rng, 1, 16));
}

export default defineCoding({
  id: "code-permission-masks",
  title: "Permission Mask Queries",
  difficulty: 5,
  topics: ["bit-manipulation", "dp", "sos-dp"],
  tags: ["bit-manipulation", "dp", "auth", "security", "backend", "math"],
  statement: `
An access-control service stores each user's permissions as a \`b\`-bit mask: bit \`j\` is set when the
user holds permission \`j\` (read, write, deploy, billing, …). An auditing tool asks many questions of
the form: **how many users hold *all* permissions in mask \`r\`?** — i.e. how many user masks \`u\`
satisfy \`u & r == r\`. Users may hold extra permissions.

Answer every query. With up to \`2·10^5\` users and \`2·10^5\` queries, checking every user for every
query is far too slow.
`,
  inputFormat: `
The first line contains three integers \`n q b\`.
The second line contains \`n\` integers — the user masks.
The third line contains \`q\` integers — the query masks.
`,
  outputFormat: "Print `q` integers separated by spaces: the answer to each query in order.",
  constraints: ["1 ≤ n, q ≤ 2·10^5", "1 ≤ b ≤ 16", "0 ≤ every mask < 2^b"],
  examples: [
    {
      input: "5 3 3\n3 5 7 1 6\n1 6 0",
      output: "4 2 5",
      explanation:
        "Masks in binary: 011, 101, 111, 001, 110. Bit 0 (query 1) is held by four users; bits 1 and 2 together (query 6 = 110) by 111 and 110; query 0 asks for nothing, so everyone matches.",
    },
    {
      input: "4 2 4\n15 9 8 1\n9 8",
      output: "2 3",
      explanation: "Query 9 = 1001 matches 1111 and 1001; query 8 = 1000 matches 1111, 1001 and 1000.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(b, users, queries):
    # Write your solution here
    return [0] * len(queries)


def main():
    data = sys.stdin.read().split()
    n, q, b = int(data[0]), int(data[1]), int(data[2])
    users = list(map(int, data[3:3 + n]))
    queries = list(map(int, data[3 + n:3 + n + q]))
    print(" ".join(map(str, solve(b, users, queries))))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`function solve(b, users, queries) {
  // Write your solution here
  return queries.map(() => 0);
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const q = nextInt();
  const b = nextInt();
  const users = [];
  for (let i = 0; i < n; i++) users.push(nextInt());
  const queries = [];
  for (let i = 0; i < q; i++) queries.push(nextInt());
  console.log(solve(b, users, queries).join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

vector<long long> solve(int b, const vector<int>& users, const vector<int>& queries) {
    // Write your solution here
    return vector<long long>(queries.size(), 0);
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, q, b;
    cin >> n >> q >> b;
    vector<int> users(n), queries(q);
    for (auto& x : users) cin >> x;
    for (auto& x : queries) cin >> x;
    vector<long long> res = solve(b, users, queries);
    for (size_t i = 0; i < res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static long[] solve(int b, int[] users, int[] queries) {
        // Write your solution here
        return new long[queries.length];
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int q = in.nextInt();
        int b = in.nextInt();
        int[] users = new int[n];
        for (int i = 0; i < n; i++) users[i] = in.nextInt();
        int[] queries = new int[q];
        for (int i = 0; i < q; i++) queries[i] = in.nextInt();
        long[] res = solve(b, users, queries);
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
    space: "O(2^b)",
    approach:
      "Count users per exact mask, then compute superset sums with SOS (sum over subsets) DP: for each bit j, for every mask without bit j, f[mask] += f[mask | 1<<j]. Afterwards f[r] = number of users whose mask contains r, so each query is O(1). Total O(b·2^b + n + q) — about 10^6 steps for b = 16 (in the scaling runs 2^b grows with n, hence n log n).",
  },
  followUps: [
    "Why does processing one bit at a time count every superset exactly once (and not several times)?",
    "For which values of b, n and q would the naive O(n·q) scan or per-query superset enumeration actually be faster?",
    "Permissions change between queries (grant/revoke). How would you support updates?",
    "How would a real database answer “users holding all of these permissions” — bitmap indexes, GIN indexes on arrays?",
  ],
  hints: [
    "There are at most 2^16 = 65,536 distinct masks. Precompute the answer for every possible query mask.",
    "Start with cnt[m] = number of users with exactly mask m. You need, for each r, the sum of cnt over all supersets of r.",
    "Add supersets one bit at a time: for each bit j, every mask without j absorbs the value of the same mask with j set.",
  ],
  timeLimitMs: 4000,
  reference,
  generate,
  edgeCases: ["1 1 1\n0\n1\n", "1 2 1\n1\n0 1\n", "3 2 16\n65535 0 32768\n65535 32768\n"],
  randomSizes: [5, 8, 300, 5000],
  large: [(rng) => masksInput(rng, 200000, 200000, 16), (rng) => masksInput(rng, 200000, 200000, 12)],
  scaling: {
    sizes: [4096, 8192, 16384, 32768, 65536],
    generate: (rng, n) => masksInput(rng, n, n, Math.min(16, Math.max(1, Math.round(Math.log2(n))))),
  },
});
