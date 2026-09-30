import "server-only";
import type { PublicSqlProblem, SqlProblem, SqlProblemSummary } from "@/lib/formats";
import { SQL_BANK, curatedSqlProblem } from "./sql-bank";
import { getGenerated, listGenerated } from "./store";

/** SQL format service: find problems (curated or generated for this user) and shape them for the browser. */

export function sqlSummary(p: SqlProblem): SqlProblemSummary {
  return { id: p.id, title: p.title, difficulty: p.difficulty, topics: p.topics, source: p.source ?? "curated" };
}

/** Generated (newest first), then the curated set. */
export function listSqlProblems(userId: string): SqlProblemSummary[] {
  return [...listGenerated<SqlProblem>(userId, "sql"), ...SQL_BANK].map(sqlSummary);
}

export function findSqlProblem(userId: string, id: string): SqlProblem | null {
  return curatedSqlProblem(id) ?? getGenerated<SqlProblem>(userId, "sql", id);
}

/** Everything the candidate may see: no reference query, no hidden datasets. */
export function publicSqlProblem(p: SqlProblem): PublicSqlProblem {
  return {
    ...sqlSummary(p),
    statement: p.statement,
    orderMatters: p.orderMatters,
    schemaSql: p.schemaSql,
    tables: p.preview ?? [],
    expectedColumns: p.expectedColumns ?? [],
    hiddenDatasets: p.hiddenSeeds.length,
    hints: p.hints ?? [],
  };
}
