import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { UpdateSavedSchema, deleteSaved, updateSaved } from "@/server/saved";

/**
 * PATCH  /api/saved/:id { note?, labels? } → { saved: SavedItemView }
 * DELETE /api/saved/:id → { ok: true }
 * Owner only (404 otherwise). Notes ≤ 2000 characters; ≤ 8 labels of ≤ 24 characters.
 */

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  rateLimit(req, "saved", { user: user.id });
  const { id } = await ctx.params;
  const patch = await readJson(req, UpdateSavedSchema, 16 * 1024);
  return json({ saved: updateSaved(user.id, id, patch) });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  rateLimit(req, "saved", { user: user.id });
  const { id } = await ctx.params;
  deleteSaved(user.id, id);
  return json({ ok: true });
});
