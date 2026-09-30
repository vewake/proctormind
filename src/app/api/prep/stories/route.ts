import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { StoryPatchSchema, createStory, storyBank } from "@/server/prep";

/**
 * GET  /api/prep/stories → StoryBankView (stories + competency coverage)
 * POST /api/prep/stories  Partial<StoryInput> → { story }
 */

export const GET = route(async () => {
  const user = await requireUser();
  return json(storyBank(user.id));
});

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "profile", { user: user.id });
  const input = await readJson(req, StoryPatchSchema, 64 * 1024);
  return json({ story: createStory(user.id, input) }, { status: 201 });
});
