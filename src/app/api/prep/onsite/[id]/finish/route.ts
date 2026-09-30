import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { finishLoop } from "@/server/prep";

/** POST /api/prep/onsite/:id/finish → { loop } — skip what's left and write the debrief. */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/prep/onsite/[id]/finish">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  return json({ loop: await finishLoop(user.id, id) });
});
