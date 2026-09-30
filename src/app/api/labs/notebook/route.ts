import { requireUser } from "@/server/auth";
import { json, notFound, route } from "@/server/http";
import { findNotebookTask, listNotebookTasks, publicNotebookTask } from "@/server/formats/notebook";
import { queryId } from "@/server/formats/schemas";

/**
 * GET /api/labs/notebook → { tasks: NotebookTaskSummary[] }
 * GET /api/labs/notebook?id=… → { task: PublicNotebookTask } (no answers, rubrics or explanations)
 */
export const GET = route(async (req) => {
  const user = await requireUser();
  const id = queryId(req);
  if (!id) return json({ tasks: listNotebookTasks(user.id) });
  const task = findNotebookTask(user.id, id);
  if (!task) throw notFound("This notebook is no longer available. Pick another one.");
  return json({ task: publicNotebookTask(task) });
});
