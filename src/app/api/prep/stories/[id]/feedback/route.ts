import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { storyFeedback } from "@/server/prep";

/** POST /api/prep/stories/:id/feedback → { story } (with fresh STAR feedback). */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/prep/stories/[id]/feedback">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  return json({ story: await storyFeedback(user.id, id) });
});
