import { requireUser } from "@/server/auth";
import { json, route } from "@/server/http";
import { parseItemIds, savedStatus } from "@/server/saved";
import type { SavedStatusResponse } from "@/lib/saved";

/**
 * GET /api/saved/status?itemIds=a,b → SavedStatusResponse — which of these items the user has saved, with the
 * saved id, note and labels (bookmark buttons and note displays). Unsaved or foreign ids are simply absent.
 */
export const GET = route(async (req: Request) => {
  const user = await requireUser();
  const ids = parseItemIds(new URL(req.url).searchParams.get("itemIds"));
  const res: SavedStatusResponse = { saved: savedStatus(user.id, ids) };
  return json(res);
});
