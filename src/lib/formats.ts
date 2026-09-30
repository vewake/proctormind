/**
 * Extra assessment formats — SQL against a real database, debugging & code review, and ML notebook tasks.
 * Usable today in Labs (/labs/sql, /labs/debug, /labs/notebook); shaped to plug into interviews / practice later.
 *
 * Client-safe: no server imports. Types named `Public*`, `*Summary`, `*Request` and `*Response` are safe to
 * send to the browser. `SqlProblem`, `DebugMeta`, `CodeReviewTask` and `NotebookTask` carry answers
 * (reference queries, fixed code, rubrics, answer keys) and stay on the server.
 */
import type { Difficulty, Language, RoleId, RunResult, StoredCodingProblem } from "./types";

/** Where a task came from: the hand-written set (works offline) or written for this user and verified. */
export type FormatSource = "curated" | "generated";

// ───────────────────────────── SQL ─────────────────────────────

export type SqlCell = string | number | null;

export interface SqlColumnInfo {
  name: string;
  /** declared type, e.g. "INTEGER", "TEXT", "REAL" ("" when undeclared) */
  type: string;
  pk: boolean;
  notNull: boolean;
  /** "table.column" this column references, if it is a foreign key */
  references: string | null;
}

/** One table of the sample dataset, for the schema browser. */
export interface SqlTablePreview {
  name: string;
  columns: SqlColumnInfo[];
  /** first rows of the sample data */
  rows: SqlCell[][];
  rowCount: number;
}

export interface SqlResultSet {
  columns: string[];
  rows: SqlCell[][];
  /** more rows than the cap were produced; only the first ones are here */
  truncated: boolean;
}

/** Server-side problem (contains the reference query and the hidden datasets). */
export interface SqlProblem {
  id: string;
  title: string;
  /** markdown: the business question, which columns to return and how to sort */
  statement: string;
  /** CREATE TABLE statements (SQLite) — public */
  schemaSql: string;
  /** INSERT statements of the visible sample data */
  seedSql: string;
  /** more datasets (full INSERT scripts for the same schema) used by hidden tests — server-only */
  hiddenSeeds: string[];
  /** a correct single SELECT/WITH query — server-only */
  referenceQuery: string;
  /** compare rows in order (the statement asks for an ORDER BY) or as multisets */
  orderMatters: boolean;
  difficulty: Difficulty;
  topics: string[];
  hints?: string[];
  /** schema browser for the sample dataset (built when the problem is defined / verified) */
  preview?: SqlTablePreview[];
  /** output columns of the reference query */
  expectedColumns?: string[];
  roleId?: RoleId;
  source?: FormatSource;
}

export interface SqlProblemSummary {
  id: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  source: FormatSource;
}

export interface PublicSqlProblem extends SqlProblemSummary {
  statement: string;
  orderMatters: boolean;
  schemaSql: string;
  tables: SqlTablePreview[];
  expectedColumns: string[];
  /** number of extra datasets the submission is checked against */
  hiddenDatasets: number;
  hints: string[];
}

/** "run" = sample data only; "submit" = sample + every hidden dataset */
export type RunMode = "run" | "submit";

export interface SqlRunRequest {
  id: string;
  query: string;
  mode: RunMode;
}

/** The visible sample dataset, in full: your rows next to the expected rows. */
export interface SqlSampleView {
  actual: SqlResultSet | null;
  expected: SqlResultSet | null;
  /** the query failed on the sample data */
  error: string | null;
  /** plain-language remarks, e.g. "Right rows, wrong order." */
  notes: string[];
}

export interface SqlRunResponse {
  /** one test per dataset (index 0 = sample, visible; the rest hidden) */
  result: RunResult;
  sample: SqlSampleView | null;
  /** submit only: every dataset matched */
  solved: boolean;
}

/** What a generated SQL problem should practise (the generate picker). */
export const SQL_FOCUS = {
  joins: { label: "Joins", brief: "multi-table INNER / LEFT JOINs, counting across relationships" },
  aggregation: { label: "Group by & having", brief: "GROUP BY with HAVING, conditional aggregation (SUM(CASE …))" },
  window: { label: "Window functions", brief: "ROW_NUMBER / RANK / DENSE_RANK, running totals, LAG / LEAD" },
  cte: { label: "Multi-step (WITH)", brief: "common table expressions (WITH) chaining several steps" },
  nulls: { label: "NULL handling", brief: "NULLs in joins, aggregates and comparisons: COALESCE, IS NULL, NOT IN pitfalls" },
  "anti-join": { label: "Missing matches", brief: "anti-joins: rows with no match (NOT EXISTS / LEFT JOIN … IS NULL)" },
} as const;
export type SqlFocus = keyof typeof SQL_FOCUS;
export const SQL_FOCUS_IDS = Object.keys(SQL_FOCUS) as SqlFocus[];

/**
 * Canonical form of one cell for comparing result sets: NULL, numbers (numeric text counts as a number;
 * rounded to 9 significant digits) and text. Two cells with the same key are considered equal.
 */
export function sqlCellKey(v: SqlCell): string {
  if (v === null) return "\u0000null";
  const n = typeof v === "number" ? v : /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/.test(v) ? Number(v) : NaN;
  if (Number.isFinite(n)) {
    if (Number.isInteger(n)) return `#${n}`;
    return `#${Number(n.toPrecision(9))}`;
  }
  return `s:${v}`;
}

export function sqlRowKey(row: SqlCell[]): string {
  return row.map(sqlCellKey).join("\u0001");
}

// ───────────────────────────── Debugging ─────────────────────────────

export type BugKind =
  | "off-by-one"
  | "wrong-comparison"
  | "missing-edge-case"
  | "mutable-default"
  | "integer-overflow"
  | "wrong-variable"
  | "wrong-operator";

export const BUG_KIND_LABELS: Record<BugKind, string> = {
  "off-by-one": "Off-by-one",
  "wrong-comparison": "Wrong comparison",
  "missing-edge-case": "Missing edge case",
  "mutable-default": "Shared mutable default",
  "integer-overflow": "Integer overflow",
  "wrong-variable": "Wrong variable",
  "wrong-operator": "Wrong operator",
};

/**
 * Marks a StoredCodingProblem as a "fix the bug" variant. Its starterCode holds the buggy program for
 * `languages` (Python first) and the problem's normal starter for the others — so the variant runs through
 * the existing coding pipeline unchanged.
 */
export interface DebugMeta {
  bugCount: number;
  /** server-only */
  bugKinds: BugKind[];
  /** a nudge that doesn't give the bug away */
  hint: string;
  /** languages whose starter code is the buggy program */
  languages: Language[];
  /** server-only: one note per bug (where it is and why it's wrong), shown after solving or giving up */
  notes: string[];
  /** server-only: the corrected programs (Python = the problem's referencePython) */
  fixedCode: Partial<Record<Language, string>>;
  /** the problem the variant was made from (bank id or generated problem id) */
  sourceId: string;
}

export type DebugCodingProblem = StoredCodingProblem & { debug: DebugMeta; source?: FormatSource };

export interface DebugTaskSummary {
  id: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  bugCount: number;
  languages: Language[];
  source: FormatSource;
}

export interface PublicDebugTask extends DebugTaskSummary {
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string[];
  examples: { input: string; output: string; explanation?: string }[];
  /** the buggy program per language */
  buggyCode: Partial<Record<Language, string>>;
  hint: string;
  sampleTests: number;
  totalTests: number;
}

export interface DebugRunRequest {
  id: string;
  language: Language;
  code: string;
  mode: RunMode;
}

export interface DebugReveal {
  bugKinds: BugKind[];
  notes: string[];
  language: Language;
  fixedCode: string;
  /** unified diff: buggy → fixed */
  diff: string;
}

export interface DebugRunResponse {
  result: RunResult;
  /** submit only: every test passed */
  solved: boolean;
  /** lines that differ from the buggy program (a small fix is the goal) */
  changedLines: number;
  /** after a successful submit: what the bugs were */
  reveal: DebugReveal | null;
}

// ───────────────────────────── Code review ─────────────────────────────

export type ReviewSeverity = "high" | "medium" | "low";
export type ReviewCategory = "bug" | "security" | "performance" | "reliability" | "concurrency" | "maintainability";

export const REVIEW_SEVERITY_WEIGHT: Record<ReviewSeverity, number> = { high: 3, medium: 2, low: 1 };

export const REVIEW_CATEGORY_LABELS: Record<ReviewCategory, string> = {
  bug: "Bug",
  security: "Security",
  performance: "Performance",
  reliability: "Reliability",
  concurrency: "Concurrency",
  maintainability: "Maintainability",
};

/** One problem planted in the change (server-only rubric). Lines are new-file line numbers. */
export interface ReviewIssue {
  id: string;
  file: string;
  line: number;
  endLine: number;
  severity: ReviewSeverity;
  category: ReviewCategory;
  title: string;
  explanation: string;
  /** words a comment about this issue likely contains (offline matching) */
  keywords: string[];
}

export interface CodeReviewTask {
  id: string;
  title: string;
  /** display name of the language, e.g. "Python", "TypeScript" */
  language: string;
  /** markdown: what the change is for (the pull-request description) */
  context: string;
  /** unified diff of the change */
  diff: string;
  issues: ReviewIssue[];
  difficulty: Difficulty;
  roleId?: RoleId;
  source?: FormatSource;
}

export interface ReviewTaskSummary {
  id: string;
  title: string;
  language: string;
  difficulty: Difficulty;
  issueCount: number;
  source: FormatSource;
}

export interface PublicReviewTask extends ReviewTaskSummary {
  context: string;
  diff: string;
}

export interface ReviewComment {
  file: string;
  /** new-file line number (removed lines are commented on at the nearest new line) */
  line: number;
  text: string;
}

export interface ReviewSubmitRequest {
  id: string;
  comments: ReviewComment[];
}

export interface ReviewIssueResult {
  id: string;
  title: string;
  severity: ReviewSeverity;
  category: ReviewCategory;
  file: string;
  line: number;
  endLine: number;
  explanation: string;
  found: boolean;
  /** index into the submitted comments of the comment that caught it */
  commentIndex: number | null;
}

export interface ReviewGrade {
  /** 0..1, severity-weighted share of issues found */
  score: number;
  found: number;
  total: number;
  issues: ReviewIssueResult[];
  /** comments that didn't match a planted issue (may still be fair points) */
  otherComments: number[];
  /** "lines": matched by position only (offline) */
  matchedBy: "meaning" | "lines";
}

// ───────────────────────────── Notebook ─────────────────────────────

export interface NotebookRubricPoint {
  point: string;
  /** words an answer covering this point likely contains (offline grading) */
  keywords: string[];
}

/** Server-side cell (answers included). */
export type NotebookCell =
  | {
      id: string;
      kind: "compute";
      /** markdown; states the rounding expected */
      prompt: string;
      explanation: string;
      /** computed by a reference program on the dataset — never typed by hand or by the model */
      answer: number;
      tolerance: { abs: number; rel: number };
      /** Python 3 (stdlib): reads the CSV on stdin, prints the answer */
      referencePython: string;
      /** decimals the prompt asks for (used to show the answer) */
      decimals: number;
      unit?: string;
    }
  | { id: string; kind: "choice"; prompt: string; explanation: string; options: string[]; answerIndex: number }
  | {
      id: string;
      kind: "short";
      prompt: string;
      explanation: string;
      rubric: NotebookRubricPoint[];
      sampleAnswer: string;
    };

export type NotebookCellKind = NotebookCell["kind"];

export interface NotebookDataset {
  /** file name shown above the table, e.g. "churn.csv" */
  name: string;
  /** CSV text with a header row, ≤ 200 data rows */
  csv: string;
  /** one or two sentences: what a row is, what the columns mean */
  description: string;
}

export interface NotebookTask {
  id: string;
  title: string;
  /** markdown: the scenario */
  intro: string;
  dataset: NotebookDataset;
  cells: NotebookCell[];
  difficulty: Difficulty;
  topics: string[];
  roleId?: RoleId;
  source?: FormatSource;
}

export type PublicNotebookCell =
  | { id: string; kind: "compute"; prompt: string; unit?: string }
  | { id: string; kind: "choice"; prompt: string; options: string[] }
  | { id: string; kind: "short"; prompt: string };

export interface NotebookTaskSummary {
  id: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  cellCount: number;
  source: FormatSource;
}

export interface PublicNotebookTask extends NotebookTaskSummary {
  intro: string;
  dataset: NotebookDataset;
  cells: PublicNotebookCell[];
}

export type NotebookAnswer =
  | { kind: "compute"; value: number }
  | { kind: "choice"; index: number }
  | { kind: "short"; text: string };

export interface NotebookCheckRequest {
  id: string;
  cellId: string;
  /** omitted with reveal = true (give up and show the answer) */
  answer?: NotebookAnswer;
  reveal?: boolean;
}

export interface NotebookCheckResponse {
  cellId: string;
  correct: boolean;
  /** 0..1 (short answers can be partly right) */
  score: number;
  feedback: string;
  /** once correct or revealed: the answer and why */
  reveal: { answer: string; explanation: string } | null;
  /** short answers: rubric points covered / missed */
  covered?: string[];
  missed?: string[];
}

// ───────────────────────────── Generation ─────────────────────────────

export type GenerateFormatRequest =
  | { format: "sql"; difficulty?: Difficulty; focus?: SqlFocus }
  | { format: "debug"; difficulty?: Difficulty; language?: Language }
  | { format: "review"; difficulty?: Difficulty }
  | { format: "notebook"; difficulty?: Difficulty };

// ───────────────────────────── Client-safe helpers ─────────────────────────────

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes, CRLF). First row = header. */
export function parseCsv(text: string): { columns: string[]; rows: string[][] } {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  let i = 0;
  const s = text.replace(/^﻿/, "");
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += c;
      i++;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      record.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else field += c;
    i++;
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const nonEmpty = records.filter((r) => !(r.length === 1 && r[0] === ""));
  const [header = [], ...rows] = nonEmpty;
  return { columns: header.map((h) => h.trim()), rows };
}

export type DiffLineType = "context" | "add" | "del";

export interface DiffLine {
  type: DiffLineType;
  text: string;
  /** line number in the old file (null for added lines) */
  oldNo: number | null;
  /** line number in the new file (null for removed lines) */
  newNo: number | null;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface DiffFile {
  /** new path (old path for deleted files) */
  path: string;
  hunks: DiffHunk[];
}

/** Parse a unified diff (`--- a/x`, `+++ b/x`, `@@ -a,b +c,d @@`) into files, hunks and numbered lines. */
export function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  let oldPath = "";
  const lines = diff.replace(/\r\n?/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  for (const raw of lines) {
    if (raw.startsWith("--- ")) {
      oldPath = raw.slice(4).trim().replace(/^a\//, "");
      continue;
    }
    if (raw.startsWith("+++ ")) {
      const p = raw.slice(4).trim().replace(/^b\//, "");
      file = { path: p === "/dev/null" ? oldPath : p, hunks: [] };
      files.push(file);
      hunk = null;
      continue;
    }
    const m = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
    if (m) {
      if (!file) {
        file = { path: oldPath || "file", hunks: [] };
        files.push(file);
      }
      oldNo = Number(m[1]);
      newNo = Number(m[2]);
      hunk = { header: raw, lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;
    if (raw.startsWith("+")) hunk.lines.push({ type: "add", text: raw.slice(1), oldNo: null, newNo: newNo++ });
    else if (raw.startsWith("-")) hunk.lines.push({ type: "del", text: raw.slice(1), oldNo: oldNo++, newNo: null });
    else if (raw.startsWith(" ") || raw === "") {
      // a bare empty line inside a hunk is an empty context line (some tools strip the leading space)
      hunk.lines.push({ type: "context", text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
    }
  }
  return files;
}

/** POST /api/labs/notebook/run — the notebook's scratch cell (Python, dataset CSV on stdin). */
export interface NotebookRunResponse {
  status: "ok" | "compile_error" | "runtime_error" | "timeout" | "internal_error";
  stdout: string;
  stderr: string;
  timeMs: number;
}
