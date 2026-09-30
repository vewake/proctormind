import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { randInt, type Rng } from "../rng";

function reference(input: string): string {
  const t = Tokens.of(input);
  const cap = t.int();
  const q = t.int();
  // JS Map iterates in insertion order: re-inserting a key moves it to the most-recent end.
  const cache = new Map<number, number>();
  const out: number[] = [];
  for (let i = 0; i < q; i++) {
    const op = t.str();
    const key = t.int();
    if (op === "GET") {
      const v = cache.get(key);
      if (v === undefined) out.push(-1);
      else {
        cache.delete(key);
        cache.set(key, v);
        out.push(v);
      }
    } else {
      const v = t.int();
      cache.delete(key);
      cache.set(key, v);
      if (cache.size > cap) cache.delete(cache.keys().next().value as number);
    }
  }
  return out.join(" ");
}

function ops(rng: Rng, q: number, cap: number, keySpace: number, getRatio: number): string[] {
  const lines: string[] = [];
  let gets = 0;
  for (let i = 0; i < q; i++) {
    const key = randInt(rng, 0, keySpace);
    if (rng() < getRatio || (i === q - 1 && gets === 0)) {
      lines.push(`GET ${key}`);
      gets++;
    } else lines.push(`PUT ${key} ${randInt(rng, 0, 1_000_000_000)}`);
  }
  return lines;
}

function generate(rng: Rng, n: number): string {
  const cap = randInt(rng, 1, Math.max(1, n <= 8 ? 3 : Math.floor(n / 4)));
  const keySpace = n <= 8 ? 4 : Math.max(1, cap * randInt(rng, 1, 3));
  const lines = ops(rng, n, cap, keySpace, 0.2 + rng() * 0.5);
  return `${cap} ${n}\n${lines.join("\n")}\n`;
}

export default defineCoding({
  id: "code-lru-cache",
  title: "LRU Cache Simulator",
  difficulty: 3,
  topics: ["hashing", "linked-list", "design"],
  tags: ["caching", "redis", "backend", "system-design", "hashing", "linked-list", "data-structures"],
  statement: `
A service keeps hot database rows in an in-memory **LRU (least recently used) cache** of capacity \`C\`.
Simulate it for a sequence of operations:

- \`GET k\` — if key \`k\` is cached, return its value and mark \`k\` as the most recently used;
  otherwise return \`-1\`.
- \`PUT k v\` — store value \`v\` under key \`k\` (overwriting any old value) and mark \`k\` as the most
  recently used. If this makes the cache hold more than \`C\` keys, evict the **least recently used**
  key.

Both operations count as a "use". Print the results of all \`GET\` operations, in order.

Aim for **O(1)** time per operation.
`,
  inputFormat: `
The first line contains two integers \`C q\` — the capacity and the number of operations.
Each of the next \`q\` lines is either \`GET k\` or \`PUT k v\`.
`,
  outputFormat: "Print the results of the `GET` operations on one line, separated by spaces.",
  constraints: [
    "1 ≤ C ≤ 10^5, 1 ≤ q ≤ 2·10^5",
    "0 ≤ k, v ≤ 10^9",
    "There is at least one GET operation",
  ],
  examples: [
    {
      input: "2 7\nPUT 1 10\nPUT 2 20\nGET 1\nPUT 3 30\nGET 2\nGET 3\nGET 1",
      output: "10 -1 30 10",
      explanation: "GET 1 makes key 2 the least recently used, so PUT 3 evicts key 2.",
    },
    {
      input: "2 6\nPUT 5 1\nPUT 6 2\nPUT 5 3\nPUT 7 4\nGET 6\nGET 5",
      output: "-1 3",
      explanation: "Updating key 5 refreshes it without growing the cache; PUT 7 then evicts key 6.",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(capacity, ops):
    # ops: list of ("GET", key, None) or ("PUT", key, value)
    # return the list of GET results in order
    # Write your solution here
    return []


def main():
    data = sys.stdin.read().split()
    capacity, q = int(data[0]), int(data[1])
    ops, p = [], 2
    for _ in range(q):
        if data[p] == "GET":
            ops.append(("GET", int(data[p + 1]), None))
            p += 2
        else:
            ops.append(("PUT", int(data[p + 1]), int(data[p + 2])))
            p += 3
    print(" ".join(map(str, solve(capacity, ops))))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// ops: array of ["GET", key] or ["PUT", key, value]; return the GET results in order
function solve(capacity, ops) {
  // Write your solution here
  return [];
}

function main() {
  ${JS_READ_TOKENS}
  const capacity = nextInt();
  const q = nextInt();
  const ops = [];
  for (let i = 0; i < q; i++) {
    const op = next();
    if (op === "GET") ops.push([op, nextInt()]);
    else ops.push([op, nextInt(), nextInt()]);
  }
  console.log(solve(capacity, ops).join(" "));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

struct Op {
    bool isGet;
    long long key;
    long long value;  // unused for GET
};

// return the GET results in order
vector<long long> solve(int capacity, const vector<Op>& ops) {
    // Write your solution here
    return {};
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int capacity, q;
    cin >> capacity >> q;
    vector<Op> ops(q);
    for (auto& op : ops) {
        string type;
        cin >> type >> op.key;
        op.isGet = (type == "GET");
        op.value = 0;
        if (!op.isGet) cin >> op.value;
    }
    vector<long long> res = solve(capacity, ops);
    for (size_t i = 0; i < res.size(); i++) cout << (i ? " " : "") << res[i];
    cout << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    // isGet[i], keys[i], values[i] (values[i] unused for GET); return the GET results in order
    static List<Long> solve(int capacity, boolean[] isGet, long[] keys, long[] values) {
        // Write your solution here
        return new ArrayList<>();
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int capacity = in.nextInt();
        int q = in.nextInt();
        boolean[] isGet = new boolean[q];
        long[] keys = new long[q];
        long[] values = new long[q];
        for (int i = 0; i < q; i++) {
            isGet[i] = in.next().equals("GET");
            keys[i] = in.nextLong();
            if (!isGet[i]) values[i] = in.nextLong();
        }
        List<Long> res = solve(capacity, isGet, keys, values);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < res.size(); i++) {
            if (i > 0) sb.append(' ');
            sb.append(res.get(i));
        }
        System.out.println(sb);
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n)",
    space: "O(C)",
    approach:
      "Hash map from key to a node in a doubly linked list ordered by recency. GET/PUT look the node up in O(1), unlink it and move it to the head; on overflow remove the tail node and its map entry. O(1) per operation, O(q) total. Language shortcuts: Python OrderedDict.move_to_end/popitem(last=False), Java LinkedHashMap(accessOrder=true), JS Map insertion order.",
  },
  followUps: [
    "Why can't a hash map alone, or a linked list alone, give O(1) for both GET and PUT?",
    "Redis doesn't keep an exact LRU list. How does its approximate LRU work, and why is that good enough?",
    "How would you make this cache safe for many threads without one global lock becoming the bottleneck?",
    "When would LFU or TTL-based expiry be a better policy than LRU? Give a workload where LRU performs badly.",
  ],
  hints: [
    "You need two things in O(1): find a key, and know which key is least recently used.",
    "A hash map finds keys; a doubly linked list keeps recency order and supports O(1) unlink/move-to-front.",
    "Store list nodes in the map so a GET can move its node to the front without searching.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: [
    "1 1\nGET 0\n",
    "1 5\nPUT 1 1\nPUT 2 2\nGET 1\nGET 2\nPUT 2 5\n",
    "3 7\nPUT 1 1\nPUT 2 2\nPUT 3 3\nGET 1\nPUT 4 4\nGET 2\nGET 3\n",
    "2 4\nPUT 1000000000 0\nGET 1000000000\nPUT 1000000000 1000000000\nGET 1000000000\n",
  ],
  randomSizes: [8, 40, 1000, 20000],
  large: [
    200000,
    (rng) => {
      const q = 200000;
      const cap = 100000;
      return `${cap} ${q}\n${ops(rng, q, cap, 150000, 0.5).join("\n")}\n`;
    },
  ],
  scaling: {
    sizes: [12500, 25000, 50000, 100000, 200000],
    generate: (rng, n) => {
      const cap = Math.max(1, Math.floor(n / 8));
      return `${cap} ${n}\n${ops(rng, n, cap, Math.max(1, Math.floor(n / 4)), 0.5).join("\n")}\n`;
    },
  },
});
