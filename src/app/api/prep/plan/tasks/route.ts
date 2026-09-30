import { z } from "zod";
import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { setTaskDone } from "@/server/prep";

/** POST /api/prep/plan/tasks { taskId, done } → { ok: true } — tick / untick a plan task by hand. */

const Body = z.object({ taskId: z.string().regex(/^\d{4}-\d{2}-\d{2}:[a-z-]+$/), done: z.boolean() });

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const { taskId, done } = await readJson(req, Body, 1024);
  setTaskDone(user.id, taskId, done);
  return json({ ok: true });
});
