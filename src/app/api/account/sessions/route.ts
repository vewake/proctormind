import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { limitAccountWrite } from "@/server/account/limits";
import { currentSessionId, listSessions, revokeOtherSessions } from "@/server/account/sessions";
import type { SessionsResponse } from "@/components/account/types";

/** GET /api/account/sessions → { sessions } — where the user is signed in (this device first). */
export const GET = route(async () => {
  const user = await requireUser();
  return json<SessionsResponse>({ sessions: listSessions(user.id, await currentSessionId()) });
});

/** DELETE /api/account/sessions → { sessions, signedOut } — signs out everywhere except this device. */
export const DELETE = route(async (req) => {
  const user = await requireUser();
  limitAccountWrite(req, user.id);
  const keep = await currentSessionId();
  const signedOut = revokeOtherSessions(user.id, keep);
  return json<SessionsResponse>({ sessions: listSessions(user.id, keep), signedOut });
});
