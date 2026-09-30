import { after } from "next/server";
import { requireUser } from "@/server/auth";
import { reconcileAfterCodingSubmit, submitItem } from "@/server/engine";
import { SubmitSchema } from "@/server/engine/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";

export const POST = route(async (req, ctx: RouteContext<"/api/interviews/[id]/submit">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  rateLimit(req, "submit", { user: user.id });
  const body = await readJson(req, SubmitSchema);
  const result = await submitItem(user.id, id, body);
  // Plan-phase explanations ("I'll use a hash map…") are judged against the final code once it exists.
  if (body.response.kind === "coding") after(() => reconcileAfterCodingSubmit(id, body.itemId));
  return json(result);
});
