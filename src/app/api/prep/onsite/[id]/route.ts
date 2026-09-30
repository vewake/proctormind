import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { getLoop } from "@/server/prep";

/** GET /api/prep/onsite/:id → { loop } (round states synced from their interviews). */
export const GET = route(async (_req: Request, ctx: RouteContext<"/api/prep/onsite/[id]">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  return json({ loop: getLoop(user.id, id) });
});
