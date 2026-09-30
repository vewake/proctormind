import { requireUser } from "@/server/auth";
import { json, notFound, route } from "@/server/http";
import { queryId } from "@/server/formats/schemas";
import { findSqlProblem, listSqlProblems, publicSqlProblem } from "@/server/formats/sql";

/**
 * GET /api/labs/sql → { problems: SqlProblemSummary[] }
 * GET /api/labs/sql?id=… → { problem: PublicSqlProblem } (no reference query, no hidden datasets)
 */
export const GET = route(async (req) => {
  const user = await requireUser();
  const id = queryId(req);
  if (!id) return json({ problems: listSqlProblems(user.id) });
  const problem = findSqlProblem(user.id, id);
  if (!problem) throw notFound("This problem is no longer available. Pick another one.");
  return json({ problem: publicSqlProblem(problem) });
});
