import { requireUser } from "@/server/auth";
import { HttpError, json, rateLimit, readJson, route } from "@/server/http";
import { canGenerate, formatContext } from "@/server/formats/context";
import { listNotebookTasks, notebookSummary } from "@/server/formats/notebook";
import { NotebookGenerateSchema } from "@/server/formats/schemas";
import { putGenerated, singleFlight } from "@/server/formats/store";
import { generateNotebookTask } from "@/server/generator/notebook";

/**
 * POST /api/labs/notebook/generate { difficulty? } → { task: NotebookTaskSummary }
 * Writes a dataset + questions for the user's role and verifies every computed answer in the sandbox
 * (~30–90 s). Daily budget: genOther.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "labGenerate", { user: user.id });
  const body = await readJson(req, NotebookGenerateSchema, 4 * 1024);
  return singleFlight(user.id, "notebook", async () => {
    const gate = await canGenerate(user.id, "genOther", true);
    if (!gate.ok) throw new HttpError(503, gate.message);
    const ctx = formatContext(user.id, body.difficulty);
    const res = await generateNotebookTask(ctx, { avoidTitles: listNotebookTasks(user.id).map((t) => t.title) });
    if (!res.ok) throw new HttpError(502, res.message);
    putGenerated(user.id, "notebook", res.item);
    return json({ task: notebookSummary(res.item) });
  });
});
