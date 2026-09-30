import { requireUser } from "@/server/auth";
import { analyzeProctorFrame, recordProctorEvent } from "@/server/engine";
import { ProctorSchema } from "@/server/engine/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";

export const POST = route(async (req, ctx: RouteContext<"/api/interviews/[id]/proctor">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  rateLimit(req, "proctor", { user: user.id });
  const body = await readJson(req, ProctorSchema);
  if ("frame" in body) {
    // webcam frames go to the vision model (also throttled per interview in analyzeProctorFrame)
    rateLimit(req, "proctorFrame", { user: user.id });
    return json(await analyzeProctorFrame(user.id, id, body));
  }
  return json(recordProctorEvent(user.id, id, body));
});
