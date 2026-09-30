import { requireUser } from "@/server/auth";
import { json, notFound, rateLimit, readJson, route } from "@/server/http";
import { assertNotInLiveInterview, debugReveal, findDebugTask } from "@/server/formats/debug";
import { DebugRevealSchema } from "@/server/formats/schemas";

/** POST /api/labs/debug/reveal { id, language } → { reveal: DebugReveal } — the candidate gave up: show the bugs. */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "reveal", { user: user.id });
  const body = await readJson(req, DebugRevealSchema, 4 * 1024);
  const task = findDebugTask(user.id, body.id);
  if (!task) throw notFound("This exercise is no longer available. Pick another one.");
  assertNotInLiveInterview(user.id, task);
  return json({ reveal: debugReveal(task, body.language) });
});
