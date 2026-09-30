import { requireUser } from "@/server/auth";
import { HttpError, json, rateLimit, readJson, route } from "@/server/http";
import { canGenerate, formatContext } from "@/server/formats/context";
import { SqlGenerateSchema } from "@/server/formats/schemas";
import { listSqlProblems, sqlSummary } from "@/server/formats/sql";
import { putGenerated, singleFlight } from "@/server/formats/store";
import { generateSqlProblem } from "@/server/generator/sql";

/**
 * POST /api/labs/sql/generate { difficulty?, focus? } → { problem: SqlProblemSummary }
 * Writes and verifies a new problem for the user's role (~20–60 s). Daily budget: genOther.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "labGenerate", { user: user.id });
  const body = await readJson(req, SqlGenerateSchema, 4 * 1024);
  return singleFlight(user.id, "sql", async () => {
    const gate = await canGenerate(user.id, "genOther", true);
    if (!gate.ok) throw new HttpError(503, gate.message);
    const ctx = formatContext(user.id, body.difficulty);
    const avoidTitles = listSqlProblems(user.id).map((p) => p.title);
    const res = await generateSqlProblem(ctx, { focus: body.focus, avoidTitles });
    if (!res.ok) throw new HttpError(502, res.message);
    putGenerated(user.id, "sql", res.item);
    return json({ problem: sqlSummary(res.item) });
  });
});
