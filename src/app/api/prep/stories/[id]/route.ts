import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { StoryPatchSchema, deleteStory, getStory, updateStory } from "@/server/prep";

/**
 * GET    /api/prep/stories/:id → { story }
 * PUT    /api/prep/stories/:id  Partial<StoryInput> → { story }
 * DELETE /api/prep/stories/:id → { ok: true }
 */

export const GET = route(async (_req: Request, ctx: RouteContext<"/api/prep/stories/[id]">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  return json({ story: getStory(user.id, id) });
});

export const PUT = route(async (req: Request, ctx: RouteContext<"/api/prep/stories/[id]">) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const { id } = await ctx.params;
  const patch = await readJson(req, StoryPatchSchema, 64 * 1024);
  return json({ story: updateStory(user.id, id, patch) });
});

export const DELETE = route(async (req: Request, ctx: RouteContext<"/api/prep/stories/[id]">) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const { id } = await ctx.params;
  deleteStory(user.id, id);
  return json({ ok: true });
});
