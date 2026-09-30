import { getCurrentUser, toUserView } from "@/server/auth";
import { json, route } from "@/server/http";

export const GET = route(async () => {
  const user = await getCurrentUser();
  return json({ user: user ? toUserView(user) : null });
});
