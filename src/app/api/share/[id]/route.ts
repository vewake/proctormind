import { requireUser } from "@/server/auth";
import { json, rateLimit, route } from "@/server/http";
import { revokeShareLink } from "@/server/progress/share";

/** DELETE /api/share/:id → { ok: true } — turns off one of the owner's links (id = the link's hash). */
export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  rateLimit(req, "share", { user: user.id });
  const { id } = await ctx.params;
  revokeShareLink(user.id, id);
  return json({ ok: true });
});
