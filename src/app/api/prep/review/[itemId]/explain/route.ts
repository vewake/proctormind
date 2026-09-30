import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { explainItem } from "@/server/prep";

/** POST /api/prep/review/:itemId/explain → { explanation } (closed items only; cached after the first call). */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/prep/review/[itemId]/explain">) => {
  const user = await requireUser();
  const { itemId } = await ctx.params;
  return json({ explanation: await explainItem(user.id, itemId) });
});
