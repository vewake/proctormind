import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { GenerateRequestSchema, generateFrontendTask } from "@/server/frontend-task";

/**
 * POST /api/labs/frontend/generate  { difficulty?, exclude? }
 *   → FrontendGenerateResponse { task, reference }  |  422 { error }
 * The reference ships with the task on purpose: the page runs it once in the sandbox (it must pass every test,
 * and the starter must fail one) before offering the task. Spends the genCoding budget.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "labGenerate", { user: user.id });
  const body = await readJson(req, GenerateRequestSchema, 16 * 1024);
  const res = await generateFrontendTask(user.id, { difficulty: body.difficulty, exclude: body.exclude ?? [] });
  if ("error" in res) return json({ error: res.error }, { status: 422 });
  return json(res);
});
