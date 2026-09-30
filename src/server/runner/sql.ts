import "server-only";
import { z } from "zod";
import {
  sqlCellKey,
  sqlRowKey,
  type RunMode,
  type SqlCell,
  type SqlProblem,
  type SqlResultSet,
  type SqlRunResponse,
  type SqlSampleView,
  type SqlTablePreview,
} from "@/lib/formats";
import type { RunResult, TestResult, TestStatus } from "@/lib/types";
import { effectiveTimeLimit } from "./limits";
import { runBatch } from "./tests";

/*
 * SQL against a real database, inside the SAME sandbox as code runs.
 *
 * Each dataset is one run of a small Python program (SQL_HARNESS_PY) in the runner sandbox: it creates an
 * in-memory SQLite database, loads the schema and that dataset, then runs the reference query and the
 * candidate's query and prints both result sets as JSON. The host compares them (ordered, or as multisets;
 * numbers with a tolerance). The candidate's SQL travels in the job's stdin — never on a command line — and
 * is fenced three times: a host-side check (single SELECT/WITH statement, no PRAGMA / ATTACH / writes), a
 * SQLite authorizer that only allows reads, and `PRAGMA query_only`. A progress handler stops queries after
 * QUERY_TIMEOUT_MS, SQLite's heap is capped, and at most MAX_RESULT_ROWS rows are returned.
 */

export const MAX_QUERY_BYTES = 10 * 1024;
const QUERY_TIMEOUT_MS = 2000;
const SETUP_TIMEOUT_MS = 3000;
export const MAX_RESULT_ROWS = 500;
const PREVIEW_ROWS = 50;
/** a result shown in a test's expected/actual text */
const TEXT_ROWS = 60;

export const SQL_HARNESS_PY = String.raw`import json, math, sqlite3, sys, time

# SQLite authorizer action codes
SETUP_ALLOWED = {1, 2, 8, 9, 18, 20, 21, 22, 23, 31, 33}  # create index/table/view, delete, insert, read, select, transaction, update, function, recursive
QUERY_ALLOWED = {20, 21, 31, 33}  # read, select, function, recursive
BLOCKED_FUNCTIONS = {"load_extension"}
MAX_SAFE = 2 ** 53


def cell(v):
    if v is None or isinstance(v, str):
        return v
    if isinstance(v, int):
        return v if -MAX_SAFE <= v <= MAX_SAFE else str(v)
    if isinstance(v, float):
        return v if math.isfinite(v) else str(v)
    if isinstance(v, bytes):
        return "x'" + v.hex() + "'"
    return str(v)


def authorizer(allowed):
    def check(action, arg1, arg2, db_name, source):
        if action == 31 and (arg2 or "").lower() in BLOCKED_FUNCTIONS:
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK if action in allowed else sqlite3.SQLITE_DENY
    return check


def quote(name):
    return '"' + name.replace('"', '""') + '"'


def describe(conn, limit):
    tables = []
    names = [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")]
    for name in names:
        q = quote(name)
        fks = {}
        for r in conn.execute("PRAGMA foreign_key_list(" + q + ")"):
            fks[r[3]] = r[2] + ("." + r[4] if r[4] else "")
        cols = [{"name": r[1], "type": r[2] or "", "pk": r[5] > 0, "notNull": bool(r[3]), "references": fks.get(r[1])}
                for r in conn.execute("PRAGMA table_info(" + q + ")")]
        count = conn.execute("SELECT COUNT(*) FROM " + q).fetchone()[0]
        rows = [[cell(v) for v in r] for r in conn.execute("SELECT * FROM " + q + " LIMIT " + str(int(limit)))]
        tables.append({"name": name, "columns": cols, "rows": rows, "rowCount": count})
    return tables


def run_query(conn, sql, timeout_ms, max_rows, deadline):
    started = time.perf_counter()
    deadline[0] = started + timeout_ms / 1000.0
    res = {"columns": [], "rows": [], "truncated": False, "error": None, "timeout": False, "timeMs": 0}
    try:
        cur = conn.execute(sql)
        res["columns"] = [d[0] for d in (cur.description or [])]
        rows = cur.fetchmany(max_rows + 1)
        res["truncated"] = len(rows) > max_rows
        res["rows"] = [[cell(v) for v in r] for r in rows[:max_rows]]
        cur.close()
    except sqlite3.OperationalError as e:
        msg = str(e)
        if msg == "interrupted":
            res["timeout"] = True
            res["error"] = "The query took too long and was stopped."
        elif msg.startswith("not authorized"):
            res["error"] = "Only read-only SELECT queries are allowed."
        else:
            res["error"] = msg
    except Exception as e:
        msg = str(e)
        if "one statement at a time" in msg:
            msg = "Only one statement is allowed."
        elif msg.startswith("not authorized"):
            msg = "Only read-only SELECT queries are allowed."
        res["error"] = msg or type(e).__name__
    res["timeMs"] = round((time.perf_counter() - started) * 1000, 1)
    deadline[0] = float("inf")
    return res


def main():
    job = json.loads(sys.stdin.read())
    out = {"setupError": None, "tables": None, "results": []}
    conn = sqlite3.connect(":memory:", isolation_level=None)
    if hasattr(conn, "setlimit"):
        conn.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED, 0)
        conn.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 2000000)
    deadline = [time.perf_counter() + job["setupMs"] / 1000.0]
    conn.set_progress_handler(lambda: 1 if time.perf_counter() > deadline[0] else 0, 1000)
    try:
        conn.execute("PRAGMA hard_heap_limit = 200000000")
        conn.execute("PRAGMA temp_store = MEMORY")
        conn.set_authorizer(authorizer(SETUP_ALLOWED))
        conn.executescript(job["schema"])
        if job["data"]:
            conn.executescript(job["data"])
        conn.set_authorizer(None)
    except Exception as e:
        out["setupError"] = str(e) or type(e).__name__
        print(json.dumps(out))
        return
    deadline[0] = float("inf")
    if job.get("describe"):
        out["tables"] = describe(conn, job["previewRows"])
    conn.execute("PRAGMA query_only = 1")
    if job.get("reverse"):
        conn.execute("PRAGMA reverse_unordered_selects = 1")
    conn.set_authorizer(authorizer(QUERY_ALLOWED))
    for q in job["queries"]:
        out["results"].append(run_query(conn, q, job["timeoutMs"], job["maxRows"], deadline))
    print(json.dumps(out, allow_nan=False))


main()
`;

// ───────────────────────────── query check (host side) ─────────────────────────────

const FORBIDDEN = new Set([
  "pragma",
  "attach",
  "detach",
  "insert",
  "update",
  "delete",
  "create",
  "drop",
  "alter",
  "vacuum",
  "reindex",
  "analyze",
  "begin",
  "commit",
  "rollback",
  "savepoint",
  "release",
  "trigger",
  "load_extension",
]);

interface Scan {
  /** lowercased bare words outside strings, quoted identifiers and comments */
  words: string[];
  /** offsets of `;` outside strings and comments */
  semicolons: number[];
  /** the query with comments removed and trailing `;` / whitespace trimmed */
  code: string;
  unterminated: boolean;
}

function scanSql(sql: string): Scan {
  const words: string[] = [];
  const semicolons: number[] = [];
  let code = "";
  let i = 0;
  let unterminated = false;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];
    if (c === "-" && next === "-") {
      while (i < n && sql[i] !== "\n") i++;
      code += " ";
      continue;
    }
    if (c === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      if (end < 0) {
        unterminated = true;
        break;
      }
      i = end + 2;
      code += " ";
      continue;
    }
    if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c;
      let j = i + 1;
      for (;;) {
        if (j >= n) {
          unterminated = true;
          break;
        }
        if (sql[j] === close) {
          if (close !== "]" && sql[j + 1] === close) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      if (unterminated) break;
      code += sql.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === ";") semicolons.push(code.length);
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(sql[j])) j++;
      words.push(sql.slice(i, j).toLowerCase());
      code += sql.slice(i, j);
      i = j;
      continue;
    }
    code += c;
    i++;
  }
  return { words, semicolons, code: code.replace(/[\s;]+$/, "").trim(), unterminated };
}

export type SqlCheck = { ok: true; sql: string } | { ok: false; message: string };

/** Host-side gate for the candidate's query: one read-only SELECT (optionally WITH …), ≤ 10 KB. */
export function checkSqlQuery(query: string): SqlCheck {
  if (Buffer.byteLength(query, "utf8") > MAX_QUERY_BYTES) {
    return { ok: false, message: "The query is too long (the limit is 10 KB)." };
  }
  if (/\u0000/.test(query)) return { ok: false, message: "The query contains an invalid character." };
  const scan = scanSql(query);
  if (scan.unterminated) return { ok: false, message: "A quote or comment is never closed." };
  if (!scan.code) return { ok: false, message: "Write a query first." };
  if (scan.semicolons.some((at) => at < scan.code.length)) {
    return { ok: false, message: "Only one statement is allowed — remove the extra `;`." };
  }
  const first = scan.words[0];
  if (first !== "select" && first !== "with") {
    return { ok: false, message: "Only a single SELECT query (optionally starting with WITH) is allowed." };
  }
  const bad = scan.words.find((w, idx) => FORBIDDEN.has(w) || (w === "replace" && scan.words[idx + 1] === "into"));
  if (bad) return { ok: false, message: `Only read-only queries are allowed (\`${bad.toUpperCase()}\` isn't).` };
  return { ok: true, sql: scan.code };
}

// ───────────────────────────── harness I/O ─────────────────────────────

const cellSchema = z.union([z.string(), z.number(), z.null()]);

const queryResultSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(cellSchema)),
  truncated: z.boolean(),
  error: z.string().nullable(),
  timeout: z.boolean(),
  timeMs: z.number(),
});

const tableSchema = z.object({
  name: z.string(),
  columns: z.array(
    z.object({ name: z.string(), type: z.string(), pk: z.boolean(), notNull: z.boolean(), references: z.string().nullish() }),
  ),
  rows: z.array(z.array(cellSchema)),
  rowCount: z.number(),
});

const harnessOutputSchema = z.object({
  setupError: z.string().nullable(),
  tables: z.array(tableSchema).nullable(),
  results: z.array(queryResultSchema),
});

export type SqlQueryResult = z.infer<typeof queryResultSchema>;

export interface SqlJob {
  schema: string;
  /** INSERT script of one dataset */
  data: string;
  queries: string[];
  /** also return the tables (schema browser) */
  describe?: boolean;
  /** PRAGMA reverse_unordered_selects — flushes out results that depend on scan order */
  reverse?: boolean;
}

export type SqlJobOutcome =
  | { kind: "ok"; setupError: string | null; tables: SqlTablePreview[] | null; results: SqlQueryResult[] }
  /** the harness process itself failed (timeout / crash / unreadable output) */
  | { kind: "crash"; timeout: boolean; message: string };

/** Raw per-input outcome of an executor (the runner's runBatch, or the generator's queued adapter). */
export interface RawRun {
  status: "ok" | "timeout" | "error";
  stdout: string;
  stderr: string;
}

export type SqlExecutor = (
  inputs: string[],
  wallLimitMs: number,
) => Promise<{ ok: true; runs: RawRun[]; sandbox: "docker" | "local" } | { ok: false; message: string; sandbox: "docker" | "local" }>;

function jobInput(job: SqlJob): string {
  return JSON.stringify({
    schema: job.schema,
    data: job.data,
    queries: job.queries,
    describe: Boolean(job.describe),
    reverse: Boolean(job.reverse),
    setupMs: SETUP_TIMEOUT_MS,
    timeoutMs: QUERY_TIMEOUT_MS,
    maxRows: MAX_RESULT_ROWS,
    previewRows: PREVIEW_ROWS,
  });
}

/** Per-input wall limit: interpreter start + loading + every query, with slack. */
function wallLimitFor(jobs: SqlJob[]): number {
  const queries = Math.max(1, ...jobs.map((j) => j.queries.length));
  return 2000 + SETUP_TIMEOUT_MS + queries * QUERY_TIMEOUT_MS;
}

/** The interactive executor: the runner's own batch (candidate runs never wait behind background work). */
const runnerExecutor: SqlExecutor = async (inputs, wallLimitMs) => {
  const perSecond = effectiveTimeLimit("python", 1000) / 1000;
  const res = await runBatch({
    language: "python",
    code: SQL_HARNESS_PY,
    inputs,
    timeLimitMs: Math.ceil(wallLimitMs / Math.max(1, perSecond)),
    maxOutputBytes: 2 * 1024 * 1024,
  });
  if (res.status !== "ok") {
    return { ok: false, message: res.compileOutput?.trim() || "The query runner failed.", sandbox: res.sandbox };
  }
  return {
    ok: true,
    sandbox: res.sandbox,
    runs: res.results.map((r) => ({
      status: r.status === "ok" ? "ok" : r.status === "timeout" ? "timeout" : "error",
      stdout: r.truncated ? "" : r.stdout,
      stderr: r.stderr,
    })),
  };
};

function parseOutcome(run: RawRun): SqlJobOutcome {
  if (run.status === "timeout") return { kind: "crash", timeout: true, message: "The query took too long and was stopped." };
  const line = run.stdout.trim().split("\n").pop() ?? "";
  try {
    const parsed = harnessOutputSchema.safeParse(JSON.parse(line));
    if (parsed.success) {
      const tables = parsed.data.tables?.map((t) => ({
        ...t,
        columns: t.columns.map((c) => ({ ...c, references: c.references ?? null })),
      }));
      return { kind: "ok", setupError: parsed.data.setupError, tables: tables ?? null, results: parsed.data.results };
    }
  } catch {
    /* fall through */
  }
  const tail = run.stderr.trim().split("\n").slice(-2).join(" ").slice(0, 300);
  return {
    kind: "crash",
    timeout: false,
    message: /MemoryError|out of memory/i.test(run.stderr)
      ? "The query used too much memory and was stopped."
      : `The query runner stopped unexpectedly${tail ? `: ${tail}` : "."}`,
  };
}

/** Run SQL jobs (one sandboxed process per job). Never throws. */
export async function runSqlJobs(
  jobs: SqlJob[],
  executor: SqlExecutor = runnerExecutor,
): Promise<{ ok: true; outcomes: SqlJobOutcome[]; sandbox: "docker" | "local" } | { ok: false; message: string; sandbox: "docker" | "local" }> {
  if (jobs.length === 0) return { ok: true, outcomes: [], sandbox: "docker" };
  try {
    const res = await executor(jobs.map(jobInput), wallLimitFor(jobs));
    if (!res.ok) return res;
    return { ok: true, sandbox: res.sandbox, outcomes: res.runs.map(parseOutcome) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e), sandbox: "docker" };
  }
}

// ───────────────────────────── comparison ─────────────────────────────

const ABS_TOL = 1e-6;
const REL_TOL = 1e-6;

function asNumber(v: SqlCell): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(v)) return Number(v);
  return null;
}

function cellsEqual(a: SqlCell, b: SqlCell): boolean {
  if (a === null || b === null) return a === b;
  const x = asNumber(a);
  const y = asNumber(b);
  if (x !== null && y !== null) return Math.abs(x - y) <= ABS_TOL + REL_TOL * Math.abs(y);
  return String(a) === String(b);
}

function rowsEqual(a: SqlCell[], b: SqlCell[]): boolean {
  return a.length === b.length && a.every((v, i) => cellsEqual(v, b[i]));
}

function sameMultiset(expected: SqlCell[][], actual: SqlCell[][]): boolean {
  if (expected.length !== actual.length) return false;
  const e = expected.map(sqlRowKey).sort();
  const a = actual.map(sqlRowKey).sort();
  if (e.every((k, i) => k === a[i])) return true;
  // tolerant fallback (floats that round differently): greedy matching
  const used = new Array<boolean>(actual.length).fill(false);
  return expected.every((row) => {
    const j = actual.findIndex((r, idx) => !used[idx] && rowsEqual(r, row));
    if (j < 0) return false;
    used[j] = true;
    return true;
  });
}

function normColumn(c: string): string {
  return c.toLowerCase().replace(/["`[\]]/g, "").replace(/^.*\./, "").trim();
}

/** Compare a candidate's result set with the expected one. Column names are only advisory. */
export function compareResultSets(
  expected: SqlResultSet,
  actual: SqlResultSet,
  orderMatters: boolean,
): { match: boolean; notes: string[] } {
  const notes: string[] = [];
  if (actual.truncated && !expected.truncated) {
    return { match: false, notes: [`Your query returned more than ${MAX_RESULT_ROWS} rows — far more than expected.`] };
  }
  if (expected.columns.length !== actual.columns.length) {
    const plural = (n: number) => `${n} column${n === 1 ? "" : "s"}`;
    return {
      match: false,
      notes: [`Expected ${plural(expected.columns.length)} (${expected.columns.join(", ")}), got ${plural(actual.columns.length)}.`],
    };
  }
  const namesDiffer = expected.columns.some((c, i) => normColumn(c) !== normColumn(actual.columns[i]));
  if (namesDiffer) {
    notes.push(`Column names differ from the expected ${expected.columns.join(", ")} — only the values are checked.`);
  }
  if (expected.rows.length !== actual.rows.length) {
    notes.unshift(`Expected ${expected.rows.length} row${expected.rows.length === 1 ? "" : "s"}, got ${actual.rows.length}.`);
    return { match: false, notes };
  }
  if (orderMatters) {
    if (expected.rows.every((r, i) => rowsEqual(actual.rows[i], r))) return { match: true, notes };
    if (sameMultiset(expected.rows, actual.rows)) notes.unshift("Right rows, but not in the requested order.");
    else notes.unshift("Some rows have different values.");
    return { match: false, notes };
  }
  if (sameMultiset(expected.rows, actual.rows)) return { match: true, notes };
  notes.unshift("Some rows have different values.");
  return { match: false, notes };
}

/** Result set as aligned text (for a test's expected / actual panes). */
export function resultText(rs: SqlResultSet): string {
  const show = (v: SqlCell) => (v === null ? "NULL" : typeof v === "number" ? String(v) : v);
  const rows = rs.rows.slice(0, TEXT_ROWS).map((r) => r.map(show));
  const widths = rs.columns.map((c, i) => Math.min(28, Math.max(c.length, ...rows.map((r) => (r[i] ?? "").length))));
  const fmt = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join("  ").trimEnd();
  const lines = [fmt(rs.columns), ...rows.map(fmt)];
  const more = rs.rows.length - rows.length;
  if (more > 0) lines.push(`… ${more} more row${more === 1 ? "" : "s"}`);
  if (rs.truncated) lines.push(`… more than ${MAX_RESULT_ROWS} rows in total`);
  if (rs.rows.length === 0) lines.push("(no rows)");
  return lines.join("\n");
}

// ───────────────────────────── candidate run ─────────────────────────────

function datasetLabel(i: number): string {
  return i === 0 ? "Sample data (the rows shown in the tables)" : `Hidden dataset ${i}`;
}

function toSet(r: SqlQueryResult): SqlResultSet {
  return { columns: r.columns, rows: r.rows, truncated: r.truncated };
}

function overall(tests: TestResult[]): RunResult["status"] {
  const first = tests.find((t) => t.status !== "passed");
  if (!first) return "ok";
  if (first.status === "failed") return "wrong_answer";
  if (first.status === "timeout") return "timeout";
  return "runtime_error";
}

/**
 * Run the candidate's query against the sample dataset ("run") or every dataset ("submit"). Hidden datasets
 * come back as status only — the response is safe to send to the browser as is.
 */
export async function runSql(problem: SqlProblem, query: string, mode: RunMode): Promise<SqlRunResponse> {
  const datasets = mode === "run" ? [problem.seedSql] : [problem.seedSql, ...problem.hiddenSeeds];
  const total = datasets.length;
  const empty = (status: RunResult["status"], message: string, sandbox: RunResult["sandbox"] = "docker"): SqlRunResponse => ({
    result: { status, compileOutput: message, tests: [], passed: 0, total, maxTimeMs: 0, sandbox },
    sample: status === "compile_error" ? { actual: null, expected: null, error: message, notes: [] } : null,
    solved: false,
  });

  const check = checkSqlQuery(query);
  if (!check.ok) return empty("compile_error", check.message);

  const batch = await runSqlJobs(
    datasets.map((data) => ({ schema: problem.schemaSql, data, queries: [problem.referenceQuery, check.sql] })),
  );
  if (!batch.ok) return empty("internal_error", batch.message, batch.sandbox);

  let sample: SqlSampleView | null = null;
  const tests: TestResult[] = [];
  for (let i = 0; i < batch.outcomes.length; i++) {
    const out = batch.outcomes[i];
    const hidden = i > 0;
    const base = { index: i, hidden, input: datasetLabel(i) };
    if (out.kind === "crash") {
      tests.push({ ...base, status: out.timeout ? "timeout" : "error", stderr: out.message, timeMs: 0 });
      if (!hidden) sample = { actual: null, expected: null, error: out.message, notes: [] };
      continue;
    }
    const [ref, cand] = out.results;
    if (out.setupError || !ref || ref.error || !cand) {
      // our dataset or reference failed — not the candidate's fault
      console.error(`[sql] problem ${problem.id} dataset ${i}: ${out.setupError ?? ref?.error ?? "missing result"}`);
      return empty("internal_error", "This problem couldn't be checked right now. Please try another one.", batch.sandbox);
    }
    const expected = toSet(ref);
    if (cand.error) {
      const status: TestStatus = cand.timeout ? "timeout" : "error";
      tests.push({ ...base, status, expected: resultText(expected), stderr: cand.error, timeMs: cand.timeMs });
      if (!hidden) sample = { actual: null, expected, error: cand.error, notes: [] };
      continue;
    }
    const actual = toSet(cand);
    const cmp = compareResultSets(expected, actual, problem.orderMatters);
    tests.push({
      ...base,
      status: cmp.match ? "passed" : "failed",
      expected: resultText(expected),
      actual: resultText(actual),
      ...(cmp.notes.length ? { stderr: cmp.notes.join("\n") } : {}),
      timeMs: cand.timeMs,
    });
    if (!hidden) sample = { actual, expected, error: null, notes: cmp.notes };
  }

  // the same error on every dataset is a problem with the query itself (syntax, unknown column …)
  const errors = tests.map((t) => (t.status === "error" ? t.stderr : null));
  const sameError = errors.length > 0 && errors.every((e) => e && e === errors[0]);
  const passed = tests.filter((t) => t.status === "passed").length;
  const full: RunResult = {
    status: sameError ? "compile_error" : overall(tests),
    ...(sameError ? { compileOutput: errors[0] ?? "" } : {}),
    tests,
    passed,
    total,
    maxTimeMs: tests.reduce((m, t) => Math.max(m, t.timeMs), 0),
    sandbox: batch.sandbox,
  };
  return {
    // hidden datasets: status only
    result: {
      ...full,
      tests: full.tests.map((t) => (t.hidden ? { index: t.index, hidden: true, status: t.status, timeMs: t.timeMs } : t)),
    },
    sample,
    solved: mode === "submit" && passed === total,
  };
}

// ───────────────────────────── verification (curated + generated problems) ─────────────────────────────

export interface SqlVerification {
  ok: boolean;
  failures: string[];
  /** schema browser of the sample dataset */
  preview: SqlTablePreview[] | null;
  /** reference result per dataset (0 = sample) */
  results: SqlResultSet[];
}

function looksTrivial(query: string): boolean {
  return /^select\s+\*\s+from\s+["`[]?\w+["`\]]?\s*$/i.test(query.replace(/;\s*$/, "").trim());
}

/**
 * Check a problem end to end: every dataset loads, the reference is a valid single read-only query, returns
 * rows on every dataset, gives the same answer when SQLite scans tables in reverse (no hidden dependence on
 * row order; ordered only via ORDER BY when orderMatters), isn't just a table dump, and the hidden datasets
 * change the answer. Also builds the schema browser.
 */
export async function verifySqlProblem(
  problem: Pick<SqlProblem, "schemaSql" | "seedSql" | "hiddenSeeds" | "referenceQuery" | "orderMatters">,
  executor?: SqlExecutor,
): Promise<SqlVerification> {
  const failures: string[] = [];
  const fail = (msg: string): SqlVerification => ({ ok: false, failures: [...failures, msg], preview: null, results: [] });
  const check = checkSqlQuery(problem.referenceQuery);
  if (!check.ok) return fail(`reference query rejected: ${check.message}`);
  if (looksTrivial(check.sql)) return fail("reference query is a plain SELECT * dump of one table");
  if (problem.hiddenSeeds.length === 0) return fail("no hidden datasets");

  const datasets = [problem.seedSql, ...problem.hiddenSeeds];
  const jobs: SqlJob[] = [];
  datasets.forEach((data, i) => {
    jobs.push({ schema: problem.schemaSql, data, queries: [check.sql], describe: i === 0 });
    jobs.push({ schema: problem.schemaSql, data, queries: [check.sql], reverse: true });
  });
  const batch = await runSqlJobs(jobs, executor);
  if (!batch.ok) return fail(`sandbox: ${batch.message}`);

  let preview: SqlTablePreview[] | null = null;
  const results: SqlResultSet[] = [];
  for (let i = 0; i < datasets.length; i++) {
    const name = i === 0 ? "sample dataset" : `hidden dataset ${i}`;
    const normal = batch.outcomes[2 * i];
    const reversed = batch.outcomes[2 * i + 1];
    if (normal.kind === "crash") return fail(`${name}: ${normal.message}`);
    if (normal.setupError) return fail(`${name} failed to load: ${normal.setupError}`);
    const r = normal.results[0];
    if (!r || r.error) return fail(`reference query failed on the ${name}: ${r?.error ?? "no result"}`);
    if (r.rows.length === 0) failures.push(`reference query returns no rows on the ${name}`);
    if (r.truncated || r.rows.length > 200) failures.push(`reference query returns too many rows on the ${name} (keep it under 200)`);
    if (i === 0) preview = normal.tables;
    const set = toSet(r);
    results.push(set);
    if (reversed.kind === "ok" && reversed.results[0] && !reversed.results[0].error) {
      const cmp = compareResultSets(set, toSet(reversed.results[0]), problem.orderMatters);
      if (!cmp.match) {
        failures.push(
          `the result on the ${name} depends on the physical row order (${cmp.notes[0] ?? "differs"}) — ` +
            (problem.orderMatters ? "ORDER BY must fully determine the order (add a tie-breaker)" : "avoid LIMIT/ties that pick arbitrary rows"),
        );
      }
    }
  }
  if (preview && results[0]) {
    // not just one table's content
    for (const t of preview) {
      if (t.rowCount === results[0].rows.length && t.rowCount <= PREVIEW_ROWS && t.columns.length === results[0].columns.length) {
        const cmp = compareResultSets({ columns: t.columns.map((c) => c.name), rows: t.rows, truncated: false }, results[0], false);
        if (cmp.match) failures.push(`the answer is simply the whole ${t.name} table`);
      }
    }
  }
  const keys = results.map((r) => r.rows.map(sqlRowKey).sort().join("\n"));
  if (keys.length > 1 && keys.every((k) => k === keys[0])) failures.push("every dataset gives the same answer — hidden datasets must differ");
  return { ok: failures.length === 0, failures, preview, results };
}

/** Canonical cell key re-exported for callers comparing single values. */
export { sqlCellKey };
