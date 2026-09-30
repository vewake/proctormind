import { requireUser } from "@/server/auth";
import { generateResumeCoach, getResumeCoach } from "@/server/coaching/resume";
import { ResumeCoachSchema } from "@/server/coaching/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";
import type { ResumeCoachResponse } from "@/lib/coaching";

/** GET /api/resume-coach → the cached review for the stored resume (never generates). */
export const GET = route(async () => {
  const user = await requireUser();
  return json<ResumeCoachResponse>(getResumeCoach(user.id));
});

/** POST /api/resume-coach { regenerate? } → makes (or reuses) the review. */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "resumeCoach", { user: user.id });
  const body = await readJson(req, ResumeCoachSchema, 4 * 1024);
  return json<ResumeCoachResponse>(await generateResumeCoach(user.id, body.regenerate ?? false));
});
