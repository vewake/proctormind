import { z } from "zod";
import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { startRound } from "@/server/prep";

/** POST /api/prep/onsite/:id/start { round } → { interviewId } — start (or resume) one round. */

const Body = z.object({ round: z.string().min(1).max(40) });

export const POST = route(async (req: Request, ctx: RouteContext<"/api/prep/onsite/[id]/start">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const { round } = await readJson(req, Body, 1024);
  rateLimit(req, "interviewCreate", { user: user.id });
  return json(await startRound(user, id, round));
});
