import { requireUser } from "@/server/auth";
import { json, rateLimit, route } from "@/server/http";
import { getUsage } from "@/server/usage";

/**
 * GET /api/usage → { usage: UsageView }
 * What the signed-in user has left of today's allowances (fresh questions, voice minutes, new sessions), with
 * friendly labels and when each resets. In-memory counts: approximate, and they restart with the server.
 */
export const GET = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "usage", { user: user.id });
  return json({ usage: await getUsage(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
});
