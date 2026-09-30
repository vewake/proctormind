import { endSession } from "@/server/auth";
import { json, route } from "@/server/http";

export const POST = route(async () => {
  await endSession();
  return json({ ok: true });
});
