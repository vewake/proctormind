import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { getMastery } from "@/server/prep";

/** GET /api/prep/mastery → MasteryView (topic mastery + review queue). */
export const GET = route(async () => {
  const user = await requireUser();
  return json(getMastery(user.id));
});
