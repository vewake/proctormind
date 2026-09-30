import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { PromptRequestSchema, labsProfile, newPrompt, toPromptView } from "@/server/sysdesign";

/**
 * POST /api/labs/system-design/prompt  { roleId?, level?, exclude? }
 *   → { prompt: SysDesignPromptView, generated: boolean }
 * A fresh system-design question for the role (defaults from the profile): generated when possible (spends the
 * genOther budget), else an unseen curated one. The grading key stays on the server.
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "labGenerate", { user: user.id });
  const body = await readJson(req, PromptRequestSchema, 16 * 1024);
  const profile = labsProfile(user.id);
  const { spec, generated } = await newPrompt(user.id, {
    roleId: body.roleId ?? profile.roleId,
    level: body.level ?? profile.level,
    exclude: body.exclude ?? [],
  });
  return json({ prompt: toPromptView(spec), generated });
});
