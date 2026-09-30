import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { GRADE_MAX_BYTES, GradeRequestSchema, gradeSubmission, labsProfile } from "@/server/sysdesign";

/**
 * POST /api/labs/system-design/grade  SysDesignGradeRequest { promptId, prompt?, diagram, notes, png? }
 *   → { feedback: SysDesignFeedback }
 * Diagram ≤ 80 components / 160 connections, labels ≤ 60 chars, PNG ≤ 600 KB. A full review spends the genOther
 * budget; without it (or offline) the answer gets the quick key-point check.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "labGrade", { user: user.id });
  const body = await readJson(req, GradeRequestSchema, GRADE_MAX_BYTES);
  const feedback = await gradeSubmission(user.id, body, labsProfile(user.id).level);
  return json({ feedback });
});
