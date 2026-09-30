import { requireUser } from "@/server/auth";
import { json, notFound, rateLimit, readJson, route } from "@/server/http";
import { findNotebookTask } from "@/server/formats/notebook";
import { NotebookRunSchema } from "@/server/formats/schemas";
import { runCustom } from "@/server/runner";

/**
 * POST /api/labs/notebook/run { id, code } → { status, stdout, stderr, timeMs }
 * The notebook's scratch cell: runs the candidate's Python in the sandbox with the dataset CSV on stdin.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "run", { user: user.id });
  const body = await readJson(req, NotebookRunSchema, 256 * 1024);
  const task = findNotebookTask(user.id, body.id);
  if (!task) throw notFound("This notebook is no longer available. Pick another one.");
  const r = await runCustom({ language: "python", code: body.code, input: task.dataset.csv, timeLimitMs: 2000 });
  return json({
    status: r.status,
    stdout: r.stdout,
    stderr: r.status === "compile_error" ? (r.compileOutput ?? r.stderr) : r.stderr,
    timeMs: r.timeMs,
  });
});
