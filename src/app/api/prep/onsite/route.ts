import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { CreateLoopSchema, createLoop, listLoops } from "@/server/prep";

/**
 * GET  /api/prep/onsite → { loops: OnsiteSummary[] }
 * POST /api/prep/onsite { roleId? } → { loop } — a new loop (retires any other active one)
 */

export const GET = route(async () => {
  const user = await requireUser();
  return json({ loops: listLoops(user.id) });
});

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const body = await readJson(req, CreateLoopSchema, 1024);
  return json({ loop: createLoop(user, body) }, { status: 201 });
});
