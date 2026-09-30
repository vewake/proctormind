import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { pick, randInt, randomWord, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const limit = t.int();
  const w = t.int();
  // per client: accepted timestamps still inside the window (array + head pointer as a queue)
  const windows = new Map<string, { q: number[]; head: number }>();
  let rejected = 0;
  for (let i = 0; i < n; i++) {
    const ts = t.int();
    const client = t.str();
    let win = windows.get(client);
    if (!win) {
      win = { q: [], head: 0 };
      windows.set(client, win);
    }
    while (win.head < win.q.length && win.q[win.head] <= ts - w) win.head++;
    if (win.q.length - win.head < limit) win.q.push(ts);
    else rejected++;
  }
  return String(rejected);
}

function generate(rng: Rng, n: number): string {
  const small = n <= 8;
  const clients = Array.from({ length: small ? randInt(rng, 1, 2) : randInt(rng, 1, Math.max(1, Math.floor(n / 50))) }, () =>
    randomWord(rng, 3, 10, "abcdefghijklmnopqrstuvwxyz0123456789"),
  );
  const limit = randInt(rng, 1, Math.max(1, Math.min(n, small ? 3 : rng() < 0.5 ? 5 : 200)));
  const w = small ? randInt(rng, 1, 5) : randInt(rng, 1, rng() < 0.5 ? 50 : 100000);
  const maxGap = small ? 2 : Math.max(1, Math.floor((w * clients.length) / Math.max(1, limit)));
  let ts = randInt(rng, 0, 10);
  const lines: string[] = [];
  for (let i = 0; i < n; i++) {
    ts = Math.min(1_000_000_000, ts + (rng() < 0.3 ? 0 : randInt(rng, 0, maxGap)));
    lines.push(`${ts} ${pick(rng, clients)}`);
  }
  return `${n} ${limit} ${w}\n${lines.join("\n")}\n`;
}

export default defineCoding({
  id: "code-api-rate-limiter",
  title: "Sliding-Window Rate Limiter",
  difficulty: 3,
  topics: ["sliding-window", "hashing", "queue"],
  tags: ["rate-limiting", "backend", "system-design", "hashing", "queue", "sliding-window", "redis", "rest-api"],
  statement: `
An API gateway protects a backend with a **sliding-log rate limiter**: each client may have at most
\`L\` *accepted* requests in any window of \`W\` seconds.

Requests are processed in the order given (timestamps never decrease). A request from client \`c\` at
time \`t\` is **accepted** if, among the requests from \`c\` that were previously accepted, fewer than
\`L\` have a timestamp in the half-open interval \`(t − W, t]\`. Otherwise it is **rejected**. Rejected
requests do not count against the limit.

Print the number of rejected requests.
`,
  inputFormat: `
The first line contains three integers \`n L W\`.
Each of the next \`n\` lines contains a request: an integer timestamp \`t\` and a client ID.
`,
  outputFormat: "Print a single integer — the number of rejected requests.",
  constraints: [
    "1 ≤ n ≤ 2·10^5",
    "1 ≤ L ≤ n, 1 ≤ W ≤ 10^9",
    "0 ≤ t ≤ 10^9, timestamps are non-decreasing",
    "Client IDs have 1 to 10 characters from `a–z` and `0–9`",
  ],
  examples: [
    {
      input: "7 2 10\n1 alice\n2 alice\n3 bob\n5 alice\n11 alice\n12 alice\n12 alice",
      output: "2",
      explanation:
        "alice's request at t=5 is rejected (1 and 2 are in (−5, 5]). At t=11 the window (1, 11] holds only t=2, so it is accepted; the first t=12 sees only t=11 in (2, 12] and is accepted; the second t=12 sees 11 and 12 and is rejected.",
    },
    {
      input: "4 1 1\n5 x\n5 x\n6 x\n6 y",
      output: "1",
      explanation: "With W = 1 the window at t=6 is (5, 6], so x's earlier request at t=5 no longer counts.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(limit, window, requests):
    # requests: list of (timestamp, client_id) in processing order
    # Write your solution here
    return 0


def main():
    data = sys.stdin.read().split()
    n, limit, window = int(data[0]), int(data[1]), int(data[2])
    requests = [(int(data[3 + 2 * i]), data[4 + 2 * i]) for i in range(n)]
    print(solve(limit, window, requests))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// requests: array of [timestamp, clientId] in processing order
function solve(limit, window, requests) {
  // Write your solution here
  return 0;
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const limit = nextInt();
  const window = nextInt();
  const requests = [];
  for (let i = 0; i < n; i++) requests.push([nextInt(), next()]);
  console.log(String(solve(limit, window, requests)));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

// requests: (timestamp, clientId) in processing order
long long solve(int limit, long long window, const vector<pair<long long, string>>& requests) {
    // Write your solution here
    return 0;
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, limit;
    long long window;
    cin >> n >> limit >> window;
    vector<pair<long long, string>> requests(n);
    for (auto& r : requests) cin >> r.first >> r.second;
    cout << solve(limit, window, requests) << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // times[i], clients[i] describe the i-th request in processing order
    static long solve(int limit, long window, long[] times, String[] clients) {
        // Write your solution here
        return 0;
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int limit = in.nextInt();
        long window = in.nextLong();
        long[] times = new long[n];
        String[] clients = new String[n];
        for (int i = 0; i < n; i++) {
            times[i] = in.nextLong();
            clients[i] = in.next();
        }
        System.out.println(solve(limit, window, times, clients));
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(n)",
    approach:
      "Keep a queue of accepted timestamps per client in a hash map. For a request at time t, pop timestamps ≤ t − W from the front (they left the window), then accept iff the queue has fewer than L entries (push t) — otherwise count a rejection. Each timestamp is pushed and popped at most once, so the total is O(n) amortized. (Equivalently: a ring buffer of the last L accepted times per client.)",
  },
  followUps: [
    "Compare sliding-log, sliding-window-counter, fixed-window and token-bucket limiters in accuracy and memory. Which would you ship?",
    "The gateway runs on 20 instances. Where does the limiter state live, and how would you keep the check-and-increment atomic (e.g. Redis sorted sets or a Lua script)?",
    "Why shouldn't rejected requests count toward the limit? What abuse or unfairness would appear if they did?",
    "Millions of clients send one request and disappear. What happens to memory, and how would you evict idle state?",
  ],
  hints: [
    "Clients are independent — group state by client ID with a hash map.",
    "Because timestamps never decrease, a client's accepted timestamps leave the window in the same order they entered: a queue.",
    "Before deciding on a request, drop timestamps ≤ t − W from the front of that client's queue.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: [
    "1 1 1\n0 a\n",
    "3 1 1000000000\n0 a\n999999999 a\n1000000000 a\n",
    "5 2 3\n1 a\n1 a\n1 a\n4 a\n4 a\n",
    "6 3 5\n0 a\n0 b\n0 a\n0 b\n0 a\n0 a\n",
  ],
  randomSizes: [8, 60, 1000, 20000],
  large: [
    200000,
    (rng) => {
      // a single hot client with a large limit: naive rescans of the window are quadratic
      const n = 200000;
      const lines: string[] = [];
      let ts = 0;
      for (let i = 0; i < n; i++) {
        ts += rng() < 0.5 ? 1 : 0;
        lines.push(`${ts} hot${rng() < 0.9 ? "" : randInt(rng, 1, 3)}`);
      }
      return `${n} 50000 70000\n${lines.join("\n")}\n`;
    },
  ],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => {
      const lines: string[] = [];
      let ts = 0;
      for (let i = 0; i < n; i++) {
        ts += randInt(rng, 0, 1);
        lines.push(`${ts} c${randInt(rng, 1, 4)}`);
      }
      return `${n} ${Math.max(1, Math.floor(n / 16))} ${Math.max(1, Math.floor(n / 4))}\n${lines.join("\n")}\n`;
    },
  },
});
