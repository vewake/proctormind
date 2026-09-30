import "server-only";
import { nanoid } from "nanoid";
import { z } from "zod";
import { SQL_FOCUS, SQL_FOCUS_IDS, type SqlFocus, type SqlProblem, type SqlResultSet } from "@/lib/formats";
import type { Difficulty, RoleId } from "@/lib/types";
import { chatJSON } from "../llm";
import { candidateLine, errorMessage, log, type FormatContext, type Generated } from "../formats/context";
import { checkSqlQuery, compareResultSets, resultText, runSqlJobs, verifySqlProblem } from "../runner/sql";

/*
 * SQL problem generation (Labs; later interviews / practice).
 *
 *   draft (LLM): statement, schema, visible sample data, 3 hidden datasets (each an edge case), reference query.
 *   verify in the sandbox (runner/sql.ts verifySqlProblem): every dataset loads; the reference is one read-only
 *     query that returns rows on every dataset, gives the same answer when SQLite scans tables in reverse
 *     (deterministic — ordered only by its ORDER BY), isn't a table dump, and the hidden datasets change it.
 *   blind solve (LLM): an independent query written from the statement + schema + sample alone must return the
 *     same rows as the reference on every dataset — otherwise the statement is ambiguous.
 *   One repair round with the exact failures; expected results are always computed by the reference query.
 */

const MAX_SCHEMA = 6000;
const MAX_SEED = 16_000;
const MAX_STATEMENT = 4000;

const DraftSchema = z.object({
  title: z.string().describe("2–5 words, Title Case, original"),
  statement: z.string().describe("markdown, 60–180 words (see STATEMENT rules)"),
  schemaSql: z.string().describe("2–4 CREATE TABLE statements (SQLite)"),
  seedSql: z.string().describe("INSERT statements: the visible sample data, 4–12 rows per table"),
  hiddenSeeds: z.array(z.string()).describe("exactly 3 complete datasets (INSERT statements for every table), each an edge case"),
  referenceQuery: z.string().describe("one SQLite SELECT (may start with WITH) answering the question exactly"),
  orderMatters: z.boolean().describe("true when the statement prescribes an ORDER BY"),
  hints: z.array(z.string()).describe("2 progressive hints that don't give the query away"),
  topics: z.array(z.string()).describe("1–3 lowercase topics, e.g. 'window functions', 'anti-join'"),
});
type Draft = z.infer<typeof DraftSchema>;

const SolveSchema = z.object({ query: z.string().describe("one SQLite SELECT query") });

const SYSTEM = `You write SQL interview problems for a hiring platform (DataLemur / LeetCode SQL / StrataScratch quality).
Everything you write is executed: the schema and datasets are loaded into SQLite 3.45, your reference query COMPUTES the
expected results, and an independent solver answers from your statement alone — any mismatch and the problem is thrown
away. Be exact.

SCHEMA (schemaSql): 2–4 CREATE TABLE statements in SQLite syntax. Types INTEGER, REAL, TEXT only. Dates are TEXT
'YYYY-MM-DD' (timestamps 'YYYY-MM-DD HH:MM:SS'). Each entity table has \`id INTEGER PRIMARY KEY\`; foreign keys use
REFERENCES table(id). snake_case names. No indexes, views, triggers, PRAGMAs or comments.

DATA: seedSql is the visible sample — INSERT statements only, 4–12 rows per table, realistic values from the domain.
hiddenSeeds are 3 more COMPLETE datasets for the same schema (INSERT statements for every table, 5–25 rows per table),
each stressing a different edge case the statement covers: NULLs in nullable columns, ties, duplicates, groups that
vanish after filtering, rows with no match, boundary dates. Each must change the answer. Only INSERT statements.

STATEMENT: markdown, 60–180 words. One or two sentences of business context, then the exact task: which rows count,
how each output column is computed (rounding "to 2 decimals" = ROUND(x, 2)), how NULLs and ties are treated, the exact
output column names in order (in \`code\`), and the row order with tie-breaks — or "Any row order is fine." when
orderMatters is false. Mention every data quirk the hidden datasets exercise (e.g. "manager_id is NULL for the CEO")
without naming the SQL technique that solves it. No headings.

REFERENCE: one SQLite SELECT (may start with WITH), no comments, no trailing semicolon. When orderMatters is true, its
ORDER BY must fully determine the order (add tie-breaks). No LIMIT unless the statement asks for a top-N with a tie
rule. Output column names exactly as the statement says (use AS). Results stay small: 1–30 rows per dataset, and never
simply every row of one table.`;

const DIFFICULTY_BRIEF: Record<Difficulty, string> = {
  1: "easy: one or two tables, a filter and a simple aggregate",
  2: "easy-medium: a join or two with GROUP BY, or rows without a match",
  3: "medium: GROUP BY + HAVING over 2–3 tables, conditional aggregation, or one window function",
  4: "medium-hard: a WITH chain plus window functions, with careful NULL and tie handling",
  5: "hard: multi-step WITH logic with ranking over ties, running totals or gaps-and-islands",
};

const ROLE_DOMAINS: Partial<Record<RoleId, string>> = {
  ml: "model predictions and labels, experiment runs, feature snapshots",
  "data-scientist": "A/B experiments, user events and conversions, product ratings",
  "data-engineer": "pipeline runs and failures, ingestion batches, event logs",
  backend: "API requests and latencies, payments and refunds, subscriptions",
  frontend: "page views and sessions, feature-flag exposure, UI errors",
  fullstack: "a SaaS product's accounts, invoices and usage",
  devops: "deployments, incidents and on-call pages, service health checks",
  mobile: "app installs, sessions and crashes by app version",
  security: "logins and failed attempts, access grants, audit logs",
};

function draftPrompt(ctx: FormatContext, focus: SqlFocus, avoid: string[]): string {
  return [
    "Write ONE SQL problem.",
    "",
    "CANDIDATE",
    candidateLine(ctx),
    "",
    `Domain ideas for this role: ${ROLE_DOMAINS[ctx.roleId] ?? "a streaming service, a marketplace, a ride-sharing app, a SaaS product"}.`,
    `Focus: ${SQL_FOCUS[focus].brief}.`,
    `Difficulty ${ctx.difficulty}/5 — ${DIFFICULTY_BRIEF[ctx.difficulty]}.`,
    ...(avoid.length ? [`Avoid repeating these problems: ${avoid.join("; ")}.`] : []),
  ].join("\n");
}

function sanitize(d: Draft): Draft {
  return {
    ...d,
    title: d.title.trim().slice(0, 80),
    statement: d.statement.trim(),
    schemaSql: d.schemaSql.trim(),
    seedSql: d.seedSql.trim(),
    hiddenSeeds: d.hiddenSeeds.map((s) => s.trim()).filter(Boolean).slice(0, 4),
    referenceQuery: d.referenceQuery.trim().replace(/;\s*$/, ""),
    hints: d.hints.map((h) => h.trim()).filter(Boolean).slice(0, 3),
    topics: d.topics.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 3),
  };
}

/** Static checks before anything runs. */
function structural(d: Draft): string[] {
  const out: string[] = [];
  if (!d.title) out.push("title is empty");
  if (d.statement.length < 80 || d.statement.length > MAX_STATEMENT) out.push("statement length is out of range");
  if (d.schemaSql.length > MAX_SCHEMA) out.push("schema is too long");
  if (!/create\s+table/i.test(d.schemaSql)) out.push("schema has no CREATE TABLE");
  const ddl = d.schemaSql.replace(/'(?:[^']|'')*'/g, "''").replace(/\bon\s+(?:delete|update)\b/gi, "");
  if (/\b(pragma|attach|trigger|view|drop|delete|update|insert)\b/i.test(ddl)) out.push("schema must contain CREATE TABLE statements only");
  for (const [name, s] of [["sample data", d.seedSql], ...d.hiddenSeeds.map((h, i) => [`hidden dataset ${i + 1}`, h])] as [string, string][]) {
    if (s.length > MAX_SEED) out.push(`${name} is too long`);
    if (!/insert\s+into/i.test(s)) out.push(`${name} has no INSERT statements`);
    if (/\b(pragma|attach|create|drop|delete|update)\b/i.test(s.replace(/'(?:[^']|'')*'/g, "''"))) {
      out.push(`${name} must contain INSERT statements only`);
    }
  }
  if (d.hiddenSeeds.length < 2) out.push("needs 3 hidden datasets");
  const q = checkSqlQuery(d.referenceQuery);
  if (!q.ok) out.push(`reference query: ${q.message}`);
  return out;
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}\n…`;
}

async function blindSolve(d: Draft): Promise<string | null> {
  try {
    const res = await chatJSON({
      system:
        "You are a strong analyst taking a SQL assessment. Write one SQLite SELECT query (WITH allowed) that answers the question exactly as stated, with the output columns and row order it asks for. No comments.",
      prompt: [`SCHEMA\n${d.schemaSql}`, `SAMPLE DATA\n${clip(d.seedSql, 5000)}`, `QUESTION\n${d.statement}`].join("\n\n"),
      schema: SolveSchema,
      effort: "medium",
      maxTokens: 3000,
      temperature: 0.2,
      name: "sql_solution",
    });
    return res.query.trim().replace(/;\s*$/, "");
  } catch (err) {
    log(`sql blind solve failed: ${errorMessage(err)}`);
    return null;
  }
}

/** Does an independently written query agree with the reference on every dataset? Returns disagreements. */
async function crossCheck(d: Draft, query: string): Promise<string[]> {
  const q = checkSqlQuery(query);
  if (!q.ok) return [];
  const datasets = [d.seedSql, ...d.hiddenSeeds];
  const batch = await runSqlJobs(datasets.map((data) => ({ schema: d.schemaSql, data, queries: [d.referenceQuery, q.sql] })));
  if (!batch.ok) return [];
  const out: string[] = [];
  batch.outcomes.forEach((o, i) => {
    if (o.kind !== "ok" || o.results.length < 2 || o.results[0].error) return;
    const [ref, other] = o.results;
    const name = i === 0 ? "the sample data" : `hidden dataset ${i}`;
    if (other.error) {
      out.push(`On ${name} the independent query failed: ${other.error}`);
      return;
    }
    const expected: SqlResultSet = { columns: ref.columns, rows: ref.rows, truncated: ref.truncated };
    const actual: SqlResultSet = { columns: other.columns, rows: other.rows, truncated: other.truncated };
    const cmp = compareResultSets(expected, actual, d.orderMatters);
    if (!cmp.match) {
      out.push(
        `On ${name} (${cmp.notes[0] ?? "rows differ"}):\nreference returned\n${clip(resultText(expected), 900)}\nindependent query returned\n${clip(resultText(actual), 900)}`,
      );
    }
  });
  return out.length ? [`An independent solver read your statement and wrote:\n${query}\n${out.slice(0, 2).join("\n\n")}`] : [];
}

async function repair(ctx: FormatContext, d: Draft, failures: string[]): Promise<Draft | null> {
  try {
    const res = await chatJSON({
      system: SYSTEM,
      prompt: [
        "Your SQL problem failed verification. Fix it and return the COMPLETE corrected problem (all fields).",
        "If an independent solver disagreed, the statement is ambiguous or the reference is wrong: make the statement",
        "precise (columns, rounding, NULLs, ties, order) and make sure the reference matches it.",
        "",
        "FAILURES",
        ...failures.map((f) => `- ${f}`),
        "",
        "CURRENT PROBLEM (JSON)",
        clip(JSON.stringify(d), 30_000),
        "",
        `Difficulty ${ctx.difficulty}/5 — keep it.`,
      ].join("\n"),
      schema: DraftSchema,
      effort: "medium",
      maxTokens: 12_000,
      temperature: 0.3,
      name: "sql_problem",
    });
    return sanitize(res);
  } catch (err) {
    log(`sql repair failed: ${errorMessage(err)}`);
    return null;
  }
}

async function evaluate(d: Draft): Promise<{ failures: string[]; problem: Omit<SqlProblem, "id"> | null }> {
  const pre = structural(d);
  if (pre.length) return { failures: pre, problem: null };
  const v = await verifySqlProblem(d);
  if (!v.ok) return { failures: v.failures, problem: null };
  const blind = await blindSolve(d);
  const disagreements = blind ? await crossCheck(d, blind) : [];
  if (disagreements.length) return { failures: disagreements, problem: null };
  return {
    failures: [],
    problem: {
      title: d.title,
      statement: d.statement,
      schemaSql: d.schemaSql,
      seedSql: d.seedSql,
      hiddenSeeds: d.hiddenSeeds,
      referenceQuery: d.referenceQuery,
      orderMatters: d.orderMatters,
      difficulty: 3,
      topics: d.topics,
      hints: d.hints,
      preview: v.preview ?? [],
      expectedColumns: v.results[0]?.columns ?? [],
      source: "generated",
    },
  };
}

/**
 * Generate + verify one SQL problem for the user's role. ~20–60 s. The caller spends the budget
 * (canGenerate) and stores the result.
 */
export async function generateSqlProblem(
  ctx: FormatContext,
  opts: { focus?: SqlFocus; avoidTitles?: string[] } = {},
): Promise<Generated<SqlProblem>> {
  const focus = opts.focus ?? SQL_FOCUS_IDS[Math.floor(Math.random() * SQL_FOCUS_IDS.length)];
  const started = Date.now();
  let draft: Draft;
  try {
    draft = sanitize(
      await chatJSON({
        system: SYSTEM,
        prompt: draftPrompt(ctx, focus, opts.avoidTitles ?? []),
        schema: DraftSchema,
        effort: "medium",
        maxTokens: 12_000,
        temperature: 0.7,
        name: "sql_problem",
      }),
    );
  } catch (err) {
    log(`sql draft failed: ${errorMessage(err)}`);
    return { ok: false, message: "Couldn't write a new problem right now. Please try again." };
  }

  let result = await evaluate(draft);
  if (!result.problem) {
    log(`sql "${draft.title}" failed verification: ${result.failures.map((f) => f.split("\n")[0]).join(" | ")}`);
    const fixed = await repair(ctx, draft, result.failures);
    if (fixed) result = await evaluate(fixed);
  }
  if (!result.problem) {
    log(`sql generation gave up after ${Math.round((Date.now() - started) / 1000)} s`);
    return { ok: false, message: "The new problem didn't pass our checks. Please try again." };
  }
  log(`sql "${result.problem.title}" verified in ${Math.round((Date.now() - started) / 1000)} s`);
  return {
    ok: true,
    item: { ...result.problem, id: `gsql_${nanoid(10)}`, difficulty: ctx.difficulty, roleId: ctx.roleId },
  };
}
