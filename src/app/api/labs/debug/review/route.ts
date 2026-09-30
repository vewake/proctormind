import type { ReviewGrade } from "@/lib/formats";
import { requireUser } from "@/server/auth";
import { json, notFound, rateLimit, readJson, route } from "@/server/http";
import { findReviewTask, gradeReview } from "@/server/formats/review";
import { ReviewSubmitSchema } from "@/server/formats/schemas";

/** POST /api/labs/debug/review { id, comments: [{ file, line, text }] } → { grade: ReviewGrade } */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "submit", { user: user.id });
  const body = await readJson(req, ReviewSubmitSchema, 128 * 1024);
  const task = findReviewTask(user.id, body.id);
  if (!task) throw notFound("This review is no longer available. Pick another one.");
  const grade: ReviewGrade = await gradeReview(task, body.comments, user.id);
  return json({ grade });
});
