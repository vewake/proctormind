import { requireUser } from "@/server/auth";
import { listAttempts, submitDrill } from "@/server/coaching/drills";
import { DrillListQuery, DrillSubmitSchema } from "@/server/coaching/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";
import type { DrillListResponse, DrillSubmitResponse } from "@/lib/coaching";

/** GET /api/drills?kind=pitch|rerecord[&ref=] → the user's recent attempts. */
export const GET = route(async (req) => {
  const user = await requireUser();
  const sp = new URL(req.url).searchParams;
  const q = DrillListQuery.parse({ kind: sp.get("kind"), ref: sp.get("ref") ?? undefined });
  return json<DrillListResponse>({ attempts: listAttempts(user.id, q.kind, q.ref) });
});

/** POST /api/drills → score + store one attempt (the model call is budgeted inside). */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "drill", { user: user.id });
  const body = await readJson(req, DrillSubmitSchema, 64 * 1024);
  const attempt = await submitDrill(user.id, body);
  return json<DrillSubmitResponse>({ attempt });
});
