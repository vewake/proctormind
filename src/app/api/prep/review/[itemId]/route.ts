import { z } from "zod";
import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { getReviewItem, markReviewed } from "@/server/prep";

/**
 * GET  /api/prep/review/:itemId → ReviewItemView (question, your attempt, cached explanation)
 * POST /api/prep/review/:itemId { outcome: "knew" | "shaky" } → { ok: true } — self-reported review
 */

export const GET = route(async (_req: Request, ctx: RouteContext<"/api/prep/review/[itemId]">) => {
  const user = await requireUser();
  const { itemId } = await ctx.params;
  return json(getReviewItem(user.id, itemId));
});

const Body = z.object({ outcome: z.enum(["knew", "shaky"]) });

export const POST = route(async (req: Request, ctx: RouteContext<"/api/prep/review/[itemId]">) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const { itemId } = await ctx.params;
  const { outcome } = await readJson(req, Body, 1024);
  markReviewed(user.id, itemId, outcome);
  return json({ ok: true });
});
