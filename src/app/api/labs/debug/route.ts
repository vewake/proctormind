import { requireUser } from "@/server/auth";
import { json, notFound, route } from "@/server/http";
import { findDebugTask, listDebugTasks, publicDebugTask } from "@/server/formats/debug";
import { findReviewTask, listReviewTasks, publicReviewTask } from "@/server/formats/review";
import { queryId } from "@/server/formats/schemas";

/**
 * GET /api/labs/debug → { tasks: DebugTaskSummary[], reviews: ReviewTaskSummary[] }
 * GET /api/labs/debug?id=… → { task: PublicDebugTask } (buggy code only; no fix, no bug list)
 * GET /api/labs/debug?review=… → { review: PublicReviewTask } (diff + context; no issue rubric)
 */
export const GET = route(async (req) => {
  const user = await requireUser();
  const id = queryId(req);
  const reviewId = queryId(req, "review");
  if (id) {
    const task = findDebugTask(user.id, id);
    if (!task) throw notFound("This exercise is no longer available. Pick another one.");
    return json({ task: publicDebugTask(task) });
  }
  if (reviewId) {
    const review = findReviewTask(user.id, reviewId);
    if (!review) throw notFound("This review is no longer available. Pick another one.");
    return json({ review: publicReviewTask(review) });
  }
  return json({ tasks: listDebugTasks(user.id), reviews: listReviewTasks(user.id) });
});
