import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { PlanInputSchema, deletePlan, getPlanView, savePlan, userTimeZone } from "@/server/prep";

/**
 * GET    /api/prep/plan → { plan: PrepPlanView | null }
 * PUT    /api/prep/plan  PrepPlanInput → { plan: PrepPlanView }   (reads a pasted job description once)
 * DELETE /api/prep/plan → { ok: true }
 */

export const GET = route(async () => {
  const user = await requireUser();
  return json({ plan: getPlanView(user.id, await userTimeZone()) });
});

export const PUT = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const input = await readJson(req, PlanInputSchema, 64 * 1024);
  const tz = await userTimeZone();
  await savePlan(user.id, input, tz);
  return json({ plan: getPlanView(user.id, tz) });
});

export const DELETE = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  deletePlan(user.id);
  return json({ ok: true });
});
