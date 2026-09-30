import { requireUser } from "@/server/auth";
import { revealAssist } from "@/server/engine";
import { RevealSchema } from "@/server/engine/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";

/**
 * POST /api/interviews/:id/reveal — RevealRequest { itemId, what: "hint" | "solution" } → RevealResponse { assist }.
 * Practice sessions only, for the active item. The only route that ever sends a reference solution.
 */
export const POST = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  rateLimit(req, "reveal", { user: user.id });
  const body = await readJson(req, RevealSchema, 4 * 1024);
  return json({ assist: await revealAssist(user.id, id, body) });
});
