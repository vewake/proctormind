import { z } from "zod";
import { requireUser } from "@/server/auth";
import { json, readJson, route } from "@/server/http";
import { draftStoriesFromResume } from "@/server/prep";

/** POST /api/prep/stories/draft { count? } → { stories } — STAR drafts from the resume, aimed at uncovered competencies. */

const Body = z.object({ count: z.number().int().min(1).max(5).optional() });

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const { count } = await readJson(req, Body, 1024);
  return json({ stories: await draftStoriesFromResume(user.id, count ?? 3) }, { status: 201 });
});
