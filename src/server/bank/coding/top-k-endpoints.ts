import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { pick, randInt, randomWord, type Rng } from "../rng";

interface Agg {
  name: string;
  cnt: number;
  sum: number;
}

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const k = t.int();
  const m = t.int();
  const agg = new Map<string, Agg>();
  for (let i = 0; i < n; i++) {
    const name = t.str();
    const lat = t.int();
    const a = agg.get(name);
    if (a) {
      a.cnt++;
      a.sum += lat;
    } else agg.set(name, { name, cnt: 1, sum: lat });
  }
  const eligible = [...agg.values()].filter((a) => a.cnt >= m);
  if (eligible.length === 0) return "NONE";
  eligible.sort((a, b) => {
    const lhs = b.sum * a.cnt; // b.avg vs a.avg, cross-multiplied (exact below 2^53)
    const rhs = a.sum * b.cnt;
    if (lhs !== rhs) return lhs - rhs;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  return eligible
    .slice(0, k)
    .map((a) => a.name)
    .join(" ");
}

const SEGMENTS = ["api", "v1", "v2", "users", "orders", "feed", "search", "auth", "login", "cart", "items", "admin", "health", "pay", "img"];

function endpointPool(rng: Rng, size: number): string[] {
  const pool = new Set<string>();
  while (pool.size < size) {
    const depth = randInt(rng, 1, 3);
    const parts = Array.from({ length: depth }, () => (rng() < 0.8 ? pick(rng, SEGMENTS) : randomWord(rng, 1, 6, "abcdefghijklmnopqrstuvwxyz0123456789")));
    pool.add(`/${parts.join("/")}`);
  }
  return [...pool];
}

function generate(rng: Rng, n: number): string {
  const small = n <= 8;
  const pool = endpointPool(rng, small ? randInt(rng, 1, 3) : randInt(rng, 1, Math.max(1, Math.floor(n / 4))));
  const maxLat = small || rng() < 0.4 ? 4 : 10000;
  const k = randInt(rng, 1, Math.min(n, small ? 3 : 20));
  const m = randInt(rng, 1, small ? 3 : Math.max(1, Math.floor(n / pool.length)));
  const lines = Array.from({ length: n }, () => `${pick(rng, pool)} ${randInt(rng, 1, maxLat)}`);
  return `${n} ${k} ${m}\n${lines.join("\n")}\n`;
}

export default defineCoding({
  id: "code-top-k-endpoints",
  title: "Top-K Slowest Endpoints",
  difficulty: 3,
  topics: ["hashing", "sorting", "heap"],
  tags: ["logging", "backend", "devops", "web-performance", "hashing", "heap", "sorting"],
  statement: `
The on-call dashboard lists the API endpoints with the **worst average latency**. You get \`n\` access-log
entries, each an endpoint path and the request latency in milliseconds.

Only endpoints with **at least \`m\` requests** are eligible (rare endpoints are too noisy). Rank the
eligible endpoints by **exact average latency, highest first**; break ties by endpoint path in
ascending ASCII order. Print the top \`k\` paths (or all eligible ones if there are fewer than \`k\`).
If no endpoint is eligible, print \`NONE\`.

Averages can be fractional — compare them exactly.
`,
  inputFormat: `
The first line contains three integers \`n k m\`.
Each of the next \`n\` lines contains an endpoint path (no spaces) and an integer latency.
`,
  outputFormat: "Print the selected endpoint paths on one line separated by spaces, or `NONE`.",
  constraints: [
    "1 ≤ n ≤ 2·10^5, 1 ≤ k ≤ n, 1 ≤ m ≤ n",
    "1 ≤ latency ≤ 10^4",
    "Paths start with `/`, have at most 30 characters from `a–z`, `0–9` and `/`",
  ],
  examples: [
    {
      input: "7 2 2\n/login 120\n/feed 300\n/login 80\n/feed 100\n/search 900\n/login 100\n/feed 200",
      output: "/feed /login",
      explanation: "/feed averages 200 ms and /login 100 ms. /search is slowest but has only 1 request (< m = 2).",
    },
    {
      input: "5 3 1\n/b 10\n/a 5\n/a 15\n/c 3\n/c 4",
      output: "/a /b /c",
      explanation: "/a and /b both average exactly 10 ms, so the path order decides; /c averages 3.5 ms.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(k, m, entries):
    # entries: list of (path, latency); return the list of selected paths
    # Write your solution here
    return []


def main():
    data = sys.stdin.read().split()
    n, k, m = int(data[0]), int(data[1]), int(data[2])
    entries = [(data[3 + 2 * i], int(data[4 + 2 * i])) for i in range(n)]
    result = solve(k, m, entries)
    print(" ".join(result) if result else "NONE")


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// entries: array of [path, latency]; return an array of selected paths
function solve(k, m, entries) {
  // Write your solution here
  return [];
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const k = nextInt();
  const m = nextInt();
  const entries = [];
  for (let i = 0; i < n; i++) entries.push([next(), nextInt()]);
  const result = solve(k, m, entries);
  console.log(result.length ? result.join(" ") : "NONE");
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// entries: (path, latency); return the selected paths in order
vector<string> solve(int k, int m, const vector<pair<string, long long>>& entries) {
    // Write your solution here
    return {};
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, k, m;
    cin >> n >> k >> m;
    vector<pair<string, long long>> entries(n);
    for (auto& e : entries) cin >> e.first >> e.second;
    vector<string> res = solve(k, m, entries);
    if (res.empty()) cout << "NONE";
    for (size_t i = 0; i < res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // paths[i], latencies[i] describe entry i; return the selected paths in order
    static List<String> solve(int k, int m, String[] paths, long[] latencies) {
        // Write your solution here
        return new ArrayList<>();
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int k = in.nextInt();
        int m = in.nextInt();
        String[] paths = new String[n];
        long[] latencies = new long[n];
        for (int i = 0; i < n; i++) {
            paths[i] = in.next();
            latencies[i] = in.nextLong();
        }
        List<String> res = solve(k, m, paths, latencies);
        System.out.println(res.isEmpty() ? "NONE" : String.join(" ", res));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n log n)",
    space: "O(e) for e distinct endpoints",
    approach:
      "Aggregate (count, sum) per path in a hash map. Filter count ≥ m, then select the top k by average using a comparator that cross-multiplies (sumA·cntB vs sumB·cntA) to stay exact, tie-breaking on path. A size-k heap gives O(n + e log k); sorting all eligible endpoints gives O(n + e log e) — both fine.",
  },
  followUps: [
    "Why compare averages by cross-multiplying instead of dividing? Could the products overflow, and in which languages?",
    "SREs usually alert on p95/p99 latency, not the mean. Why, and how would you compute percentiles per endpoint?",
    "The logs are 500 GB spread across 200 servers. How would you compute the global top-k?",
    "A size-k heap versus sorting all endpoints — when does each win, and what does the heap need to compare?",
  ],
  hints: [
    "First aggregate: per path, keep the number of requests and the total latency.",
    "Comparing avgA > avgB is the same as sumA·cntB > sumB·cntA when counts are positive — no floating point needed.",
    "Filter by m before ranking, then sort (or keep a size-k heap) with a two-key comparator.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: [
    "2 1 3\n/x 5\n/y 6\n",
    "1 5 1\n/only 42\n",
    "4 2 1\n/a/b 7\n/a 7\n/ab 7\n/a0 7\n",
    "6 2 2\n/p 1\n/q 3\n/p 2\n/q 1\n/r 10000\n/r 1\n",
  ],
  randomSizes: [8, 50, 2000, 30000],
  large: [
    200000,
    (rng) => {
      // many endpoints with nearly equal averages (exactness matters)
      const n = 200000;
      const pool = endpointPool(rng, 5000);
      const lines = Array.from({ length: n }, () => `${pick(rng, pool)} ${randInt(rng, 9998, 10000)}`);
      return `${n} 100 20\n${lines.join("\n")}\n`;
    },
  ],
  scaling: {
    sizes: [6250, 12500, 25000, 50000, 100000],
    generate: (rng, n) => {
      const pool = endpointPool(rng, Math.max(1, Math.floor(n / 5)));
      const lines = Array.from({ length: n }, () => `${pick(rng, pool)} ${randInt(rng, 1, 10000)}`);
      return `${n} 10 1\n${lines.join("\n")}\n`;
    },
  },
});
