import { requireUser } from "@/server/auth";
import { updatePracticeSettings } from "@/server/engine";
import { UpdatePracticeSettingsSchema } from "@/server/engine/schemas";
import { json, rateLimit, readJson, route } from "@/server/http";

/**
 * PATCH /api/interviews/:id/settings — UpdatePracticeSettingsRequest (partial PracticeSettings) → { settings }.
 * Practice sessions only, while active; applies from the next question.
 */
export const PATCH = route(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  rateLimit(req, "practiceSettings", { user: user.id });
  const body = await readJson(req, UpdatePracticeSettingsSchema, 8 * 1024);
  return json({ settings: updatePracticeSettings(user.id, id, body) });
});
