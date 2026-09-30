import { defineCoding, Tokens } from "./_kit";
import { JAVA_READER, JS_READ_TOKENS } from "./_starter";
import { pick, randInt, randomWord, type Rng } from "../rng";

interface Group {
  dept: string;
  count: number;
  sum: number;
  max: number;
}

function reference(input: string): string {
  const t = Tokens.of(input);
  const n = t.int();
  const h = t.int();
  const groups = new Map<string, Group>();
  for (let i = 0; i < n; i++) {
    const dept = t.str();
    const amount = t.int();
    const g = groups.get(dept);
    if (g) {
      g.count++;
      g.sum += amount;
      if (amount > g.max) g.max = amount;
    } else groups.set(dept, { dept, count: 1, sum: amount, max: amount });
  }
  const rows = [...groups.values()].filter((g) => g.count >= h);
  if (rows.length === 0) return "EMPTY";
  rows.sort((a, b) => b.sum - a.sum || (a.dept < b.dept ? -1 : a.dept > b.dept ? 1 : 0));
  return rows.map((g) => `${g.dept} ${g.count} ${g.sum} ${g.max}`).join("\n");
}

function generate(rng: Rng, n: number): string {
  const small = n <= 8;
  const nGroups = small ? randInt(rng, 1, 4) : randInt(rng, 1, Math.max(1, Math.floor(n / randInt(rng, 2, 50))));
  const depts = Array.from({ length: nGroups }, () => (small ? randomWord(rng, 1, 2, "ab") : randomWord(rng, 2, 10)));
  const hiAmount = small || rng() < 0.3 ? 5 : 1_000_000_000;
  const h = randInt(rng, 1, small ? 3 : Math.max(1, Math.floor(n / nGroups) + 1));
  const lines = Array.from({ length: n }, () => `${pick(rng, depts)} ${randInt(rng, 1, hiAmount)}`);
  return `${n} ${h}\n${lines.join("\n")}\n`;
}

export default defineCoding({
  id: "code-sql-group-by",
  title: "GROUP BY Aggregation",
  difficulty: 2,
  topics: ["hashing", "sorting"],
  tags: ["sql", "databases", "data", "hashing", "sorting", "backend"],
  statement: `
You're implementing the aggregation step of a tiny query engine. Given the rows of an \`expenses\`
table with columns \`(dept, amount)\`, produce the result of:

\`\`\`sql
SELECT dept, COUNT(*), SUM(amount), MAX(amount)
FROM expenses
GROUP BY dept
HAVING COUNT(*) >= h
ORDER BY SUM(amount) DESC, dept ASC;
\`\`\`

Print one result row per line. If no group satisfies the \`HAVING\` clause, print \`EMPTY\`.
`,
  inputFormat: `
The first line contains two integers \`n h\` — the number of rows and the HAVING threshold.
Each of the next \`n\` lines contains a row: \`dept amount\`.
`,
  outputFormat:
    "Print each result row on its own line as `dept count sum max`, in the ORDER BY order, or the single word `EMPTY`.",
  constraints: [
    "1 ≤ h ≤ n ≤ 2·10^5",
    "`dept` has 1 to 10 lowercase English letters",
    "1 ≤ amount ≤ 10^9 (sums need 64-bit integers)",
  ],
  examples: [
    {
      input: "6 2\neng 300\nops 50\neng 200\nhr 90\nops 70\neng 100",
      output: "eng 3 600 300\nops 2 120 70",
      explanation: "`hr` has only one row, so HAVING COUNT(*) >= 2 removes it.",
    },
    {
      input: "5 1\nqa 40\nml 25\nml 15\nhr 10\nfin 40",
      output: "fin 1 40 40\nml 2 40 25\nqa 1 40 40\nhr 1 10 10",
      explanation: "`fin`, `ml` and `qa` all sum to 40, so they are ordered by name.",
    },
    {
      input: "3 2\na 5\nb 6\nc 7",
      output: "EMPTY",
    },
  ],
  starterCode: {
    python: String.raw`import sys


def solve(h, rows):
    # rows: list of (dept, amount)
    # return a list of (dept, count, total, maximum) tuples in the required order
    # Write your solution here
    return []


def main():
    data = sys.stdin.read().split()
    n, h = int(data[0]), int(data[1])
    rows = [(data[2 + 2 * i], int(data[3 + 2 * i])) for i in range(n)]
    result = solve(h, rows)
    if not result:
        print("EMPTY")
    else:
        print("\n".join(f"{d} {c} {s} {m}" for d, c, s, m in result))


if __name__ == "__main__":
    main()
`,
    javascript: String.raw`// rows: array of [dept, amount]
// return an array of [dept, count, total, maximum] in the required order
function solve(h, rows) {
  // Write your solution here
  return [];
}

function main() {
  ${JS_READ_TOKENS}
  const n = nextInt();
  const h = nextInt();
  const rows = [];
  for (let i = 0; i < n; i++) rows.push([next(), nextInt()]);
  const result = solve(h, rows);
  console.log(result.length === 0 ? "EMPTY" : result.map((r) => r.join(" ")).join("\n"));
}

main();
`,
    cpp: String.raw`#include <bits/stdc++.h>
using namespace std;

struct Row {
    string dept;
    long long count, total, maximum;
};

// rows: (dept, amount); return result rows in the required order
vector<Row> solve(int h, const vector<pair<string, long long>>& rows) {
    // Write your solution here
    return {};
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    int n, h;
    cin >> n >> h;
    vector<pair<string, long long>> rows(n);
    for (auto& r : rows) cin >> r.first >> r.second;
    vector<Row> result = solve(h, rows);
    if (result.empty()) cout << "EMPTY\n";
    for (const Row& r : result) cout << r.dept << " " << r.count << " " << r.total << " " << r.maximum << "\n";
    return 0;
}
`,
    java: String.raw`import java.io.*;
import java.util.*;

public class Main {
    static final class Row {
        String dept;
        long count, total, maximum;

        Row(String dept, long count, long total, long maximum) {
            this.dept = dept;
            this.count = count;
            this.total = total;
            this.maximum = maximum;
        }
    }

    // return result rows in the required order
    static List<Row> solve(int h, String[] depts, long[] amounts) {
        // Write your solution here
        return new ArrayList<>();
    }

    public static void main(String[] args) throws IOException {
        FastReader in = new FastReader(System.in);
        int n = in.nextInt();
        int h = in.nextInt();
        String[] depts = new String[n];
        long[] amounts = new long[n];
        for (int i = 0; i < n; i++) {
            depts[i] = in.next();
            amounts[i] = in.nextLong();
        }
        List<Row> result = solve(h, depts, amounts);
        StringBuilder sb = new StringBuilder();
        if (result.isEmpty()) sb.append("EMPTY\n");
        for (Row r : result) sb.append(r.dept).append(' ').append(r.count).append(' ').append(r.total).append(' ').append(r.maximum).append('\n');
        System.out.print(sb);
    }

${JAVA_READER}
}
`,
  },
  optimal: {
    time: "O(n log n)",
    space: "O(g) for g groups",
    approach:
      "Hash aggregation: one pass with a map dept → (count, sum, max). Filter groups by count ≥ h (HAVING runs after grouping), then sort the surviving g groups by (−sum, dept). O(n + g log g); worst case g = n.",
  },
  followUps: [
    "Databases implement GROUP BY with either hash aggregation or sort-based aggregation. When would the planner prefer each?",
    "What is the difference between WHERE and HAVING, and where would a filter like amount > 100 belong?",
    "How would you run this if the table were 1 TB and didn't fit in memory?",
    "Which index could speed up this query in Postgres or MySQL, and would it help ORDER BY SUM(amount)?",
  ],
  hints: [
    "Aggregate first: one pass with a hash map from dept to its running count, sum and max.",
    "HAVING filters groups, not rows — apply it after aggregating, then sort the groups with a two-key comparator.",
  ],
  timeLimitMs: 3000,
  reference,
  generate,
  edgeCases: ["1 1\nsolo 7\n", "1 2\nsolo 7\n", "4 2\nb 5\na 5\nb 5\na 5\n", "3 1\nx 1000000000\nx 1000000000\nx 1000000000\n"],
  randomSizes: [6, 8, 200, 5000],
  large: [
    200000,
    (rng) => {
      // many distinct groups: every dept appears once or twice
      const n = 200000;
      const depts = Array.from({ length: 120000 }, () => randomWord(rng, 6, 10));
      const lines = Array.from({ length: n }, () => `${pick(rng, depts)} ${randInt(rng, 1, 1_000_000_000)}`);
      return `${n} 2\n${lines.join("\n")}\n`;
    },
  ],
  scaling: {
    sizes: [6250, 12500, 25000, 50000, 100000],
    generate: (rng, n) => {
      const depts = Array.from({ length: Math.max(1, Math.floor(n / 4)) }, () => randomWord(rng, 5, 10));
      const lines = Array.from({ length: n }, () => `${pick(rng, depts)} ${randInt(rng, 1, 1_000_000_000)}`);
      return `${n} 1\n${lines.join("\n")}\n`;
    },
  },
});
