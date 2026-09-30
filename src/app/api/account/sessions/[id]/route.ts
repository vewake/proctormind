import { requireUser } from "@/server/auth";
import { badRequest, json, notFound, route } from "@/server/http";
import { limitAccountWrite } from "@/server/account/limits";
import { currentSessionId, listSessions, revokeSession } from "@/server/account/sessions";
import type { SessionsResponse } from "@/components/account/types";

/**
 * DELETE /api/account/sessions/:id → { sessions, signedOut: 1 } — signs out one other device. `id` is the
 * handle from GET /api/account/sessions; only the caller's own sessions match, and never this device.
 */
export const DELETE = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  limitAccountWrite(req, user.id);
  const { id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{22}$/.test(id)) throw badRequest("Unknown device");
  const keep = await currentSessionId();
  if (!revokeSession(user.id, id, keep)) throw notFound("That device is already signed out.");
  return json<SessionsResponse>({ sessions: listSessions(user.id, keep), signedOut: 1 });
});
