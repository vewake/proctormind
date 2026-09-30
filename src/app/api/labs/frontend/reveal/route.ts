import { requireUser } from "@/server/auth";
import { json, notFound, rateLimit, readJson, route } from "@/server/http";
import { RevealRequestSchema, findTask } from "@/server/frontend-task";

/**
 * POST /api/labs/frontend/reveal  { taskId } → FrontendRevealResponse { solution }
 * The explicit "show solution" path: the only way a curated task's reference solution reaches the browser.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "reveal", { user: user.id });
  const { taskId } = await readJson(req, RevealRequestSchema, 4 * 1024);
  const spec = findTask(user.id, taskId);
  if (!spec) throw notFound("That task isn't available any more.");
  return json({ solution: spec.reference });
});
