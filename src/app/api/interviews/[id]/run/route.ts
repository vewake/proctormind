import { requireUser } from "@/server/auth";
import { runCode } from "@/server/engine";
import { RunSchema } from "@/server/engine/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";

export const POST = route(async (req, ctx: RouteContext<"/api/interviews/[id]/run">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  rateLimit(req, "run", { user: user.id });
  const body = await readJson(req, RunSchema);
  return json({ result: await runCode(user.id, id, body) });
});
