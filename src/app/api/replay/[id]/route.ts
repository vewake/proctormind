import { requireUser } from "@/server/auth";
import { getReplay } from "@/server/coaching/replay";
import { json, route } from "@/server/http";
import type { ReplayView } from "@/lib/coaching";

/** GET /api/replay/:id → the session replay (owner only; 404 otherwise). */
export const GET = route(async (_req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  return json<{ replay: ReplayView }>({ replay: getReplay(user.id, id) });
});
