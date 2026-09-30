import { requireUser } from "@/server/auth";
import { json, notFound, rateLimit, readJson, route } from "@/server/http";
import { checkNotebookCell, findNotebookTask } from "@/server/formats/notebook";
import { NotebookCheckSchema } from "@/server/formats/schemas";

/**
 * POST /api/labs/notebook/check { id, cellId, answer?, reveal? } → NotebookCheckResponse
 * The answer and explanation come back only when the answer is right, or with reveal = true.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  const body = await readJson(req, NotebookCheckSchema, 16 * 1024);
  rateLimit(req, body.reveal ? "reveal" : body.answer?.kind === "short" ? "submit" : "run", { user: user.id });
  const task = findNotebookTask(user.id, body.id);
  if (!task) throw notFound("This notebook is no longer available. Pick another one.");
  const res = await checkNotebookCell(task, body.cellId, body.answer, Boolean(body.reveal), user.id);
  if (!res) throw notFound("That cell doesn't exist.");
  return json(res);
});
