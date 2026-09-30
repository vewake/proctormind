import { requireUser } from "@/server/auth";
import { listPastAnswers } from "@/server/coaching/drills";
import { json, route } from "@/server/http";
import type { PastAnswer } from "@/lib/coaching";

/** GET /api/drills/answers → the user's past answers the re-record drill can use. */
export const GET = route(async () => {
  const user = await requireUser();
  return json<{ answers: PastAnswer[] }>({ answers: listPastAnswers(user.id) });
});
