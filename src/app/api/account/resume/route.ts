import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { deleteResume } from "@/server/account/delete";
import { limitAccountWrite } from "@/server/account/limits";

/**
 * DELETE /api/account/resume → { ok: true, deleted } — removes the resume file name, text, parsed details and
 * the resume review; focus areas fall back to the role's. The profile and all history stay.
 */
export const DELETE = route(async (req) => {
  const user = await requireUser();
  limitAccountWrite(req, user.id);
  const deleted = deleteResume(user.id);
  return json({ ok: true as const, deleted });
});
