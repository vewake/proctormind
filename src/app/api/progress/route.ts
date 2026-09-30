import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { getProgress, getToday, userPrefs } from "@/server/progress";
import { isRoleId } from "@/lib/roles";

/**
 * GET /api/progress?role=<RoleId> → { progress: ProgressView }
 * GET /api/progress?view=today[&role=] → { today: { challenge, habit, roleLabel } }  (daily challenge + streaks)
 * Role defaults to the profile's. "Today" follows the pm-tz cookie (UTC until the browser sets it).
 */
export const GET = route(async (req: Request) => {
  const user = await requireUser();
  const params = new URL(req.url).searchParams;
  const role = params.get("role");
  const roleId = isRoleId(role) ? role : null;
  const prefs = await userPrefs();
  if (params.get("view") === "today") return json({ today: getToday(user.id, { ...prefs, roleId }) });
  return json({ progress: getProgress(user.id, { ...prefs, roleId }) });
});
