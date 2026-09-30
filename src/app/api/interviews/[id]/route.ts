import { requireUser } from "@/server/auth";
import { getInterviewState } from "@/server/engine";
import { json, route } from "@/server/http";

/**
 * GET /api/interviews/:id → InterviewStateView. A timed session nobody has begun yet has its question withheld
 * (POST /begin returns it) — the room only re-reads the item list from here.
 */
export const GET = route(async (_req, ctx: RouteContext<"/api/interviews/[id]">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  return json(await getInterviewState(user.id, id, { withholdUntilBegin: true }));
});
