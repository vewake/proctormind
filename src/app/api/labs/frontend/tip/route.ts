import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { TipRequestSchema, frontendTip } from "@/server/frontend-task";

/**
 * POST /api/labs/frontend/tip  FrontendTipRequest { taskId, task?, results, files }
 *   → FrontendTipResponse { tip }
 * One or two coaching sentences after a test run (never the solution).
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "reveal", { user: user.id });
  const body = await readJson(req, TipRequestSchema, 256 * 1024);
  return json({ tip: await frontendTip(user.id, body) });
});
