import { requireUser } from "@/server/auth";
import { badRequest, json, notFound, rateLimit, readJson, route } from "@/server/http";
import { assertNotInLiveInterview, findDebugTask, runDebug } from "@/server/formats/debug";
import { DebugRunSchema } from "@/server/formats/schemas";

/**
 * POST /api/labs/debug/run { id, language, code, mode: "run" | "submit" } → DebugRunResponse
 * Runs the candidate's fix in the sandbox: sample tests ("run") or every test ("submit"; hidden ones status only).
 * Submitting is refused while the task's source question is open in one of the user's live sessions.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  const body = await readJson(req, DebugRunSchema, 256 * 1024);
  rateLimit(req, body.mode === "submit" ? "submit" : "run", { user: user.id });
  const task = findDebugTask(user.id, body.id);
  if (!task) throw notFound("This exercise is no longer available. Pick another one.");
  if (!task.debug.languages.includes(body.language)) throw badRequest("This exercise isn't available in that language.");
  if (body.mode === "submit") assertNotInLiveInterview(user.id, task);
  return json(await runDebug(task, body.language, body.code, body.mode));
});
