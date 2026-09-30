import { requireUser } from "@/server/auth";
import { beginInterview } from "@/server/engine";
import { json, rateLimit, route } from "@/server/http";

/**
 * POST /api/interviews/:id/begin → { startedAt, currentItem } — the candidate pressed Begin. The first call on a
 * session with nothing answered yet moves the clock's start to now; later calls return the stored start
 * (idempotent). `currentItem` is the full current question (withheld from the room state before Begin).
 */
export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  rateLimit(req, "begin", { user: user.id });
  return json(beginInterview(user.id, id));
});
