import { requireUser } from "@/server/auth";
import { createInterview, listInterviews } from "@/server/engine";
import { CreateInterviewSchema } from "@/server/engine/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";

export const GET = route(async () => {
  const user = await requireUser();
  return json({ interviews: listInterviews(user.id) });
});

export const POST = route(async (req) => {
  const user = await requireUser();
  const body = await readJson(req, CreateInterviewSchema, 16 * 1024);
  // every session starts background LLM generation for its whole plan: bursts + daily caps
  rateLimit(req, "interviewCreate", { user: user.id });
  const { id } = await createInterview(user, body);
  return json({ id }, { status: 201 });
});
