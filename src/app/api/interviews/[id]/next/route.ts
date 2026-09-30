import { requireUser } from "@/server/auth";
import { nextItem } from "@/server/engine";
import { NextSchema } from "@/server/engine/schemas";
import { badRequest, json, rateLimit, route } from "@/server/http";
import { getOwnedInterview } from "@/server/queries";

export const POST = route(async (req, ctx: RouteContext<"/api/interviews/[id]/next">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  // untimed practice has no plan length to bound it: each `next` may start background generation
  if (getOwnedInterview(user.id, id).mode === "practice") rateLimit(req, "practiceNext", { user: user.id });
  // The body is optional ({ itemId? }); tolerate an empty body.
  const text = await req.text();
  let raw: unknown = {};
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw badRequest("Invalid JSON body");
    }
  }
  const body = NextSchema.parse(raw ?? {});
  return json(await nextItem(user.id, id, body));
});
