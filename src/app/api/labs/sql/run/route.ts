import type { SqlRunResponse } from "@/lib/formats";
import { requireUser } from "@/server/auth";
import { json, notFound, rateLimit, readJson, route } from "@/server/http";
import { SqlRunSchema } from "@/server/formats/schemas";
import { findSqlProblem } from "@/server/formats/sql";
import { runSql } from "@/server/runner/sql";

/**
 * POST /api/labs/sql/run { id, query, mode: "run" | "submit" } → SqlRunResponse
 * "run" checks the sample data; "submit" also every hidden dataset (status only). The query runs in the sandbox.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  const body = await readJson(req, SqlRunSchema, 64 * 1024);
  rateLimit(req, body.mode === "submit" ? "submit" : "run", { user: user.id });
  const problem = findSqlProblem(user.id, body.id);
  if (!problem) throw notFound("This problem is no longer available. Pick another one.");
  const res: SqlRunResponse = await runSql(problem, body.query, body.mode);
  return json(res);
});
