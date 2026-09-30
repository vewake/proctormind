import { notFound } from "next/navigation";
import type { User } from "@/server/db/schema";
import { json, rateLimit, route } from "@/server/http";
import { userPrefs } from "@/server/progress/dates";
import { getAdminUser } from "@/server/usage/admin";
import { getAdminStats } from "@/server/usage/stats";

/**
 * GET /api/admin/stats → { stats: AdminStats }   (owner only — ADMIN_EMAILS)
 * Anyone else, signed in or not, gets Next's plain 404 (the same as an unknown URL), checked before the rate
 * limit so a 429 can't reveal the route either.
 */
const handler = route<User>(async (req, admin) => {
  rateLimit(req, "usage", { user: admin.id });
  const { tz } = await userPrefs();
  return json({ stats: await getAdminStats(tz) }, { headers: { "Cache-Control": "private, no-store" } });
});

export async function GET(req: Request): Promise<Response> {
  const admin = await getAdminUser();
  if (!admin) notFound();
  return handler(req, admin);
}
