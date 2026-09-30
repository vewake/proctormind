import { requireUser } from "@/server/auth";
import { json, rateLimit, readJson, route } from "@/server/http";
import { SaveItemSchema, SavedFiltersSchema, listSaved, saveItem } from "@/server/saved";

/**
 * GET  /api/saved?kind=&topic=&label=&q= → SavedListResponse (the user's saved questions, newest first)
 * POST /api/saved { itemId, interviewId?, note?, labels? } → SaveItemResponse
 *   Idempotent per user + item (201 when created, 200 when already saved). The item must be one of the
 *   user's and closed (answered or skipped).
 */

export const GET = route(async (req: Request) => {
  const user = await requireUser();
  const p = new URL(req.url).searchParams;
  const filters = SavedFiltersSchema.parse({
    kind: p.get("kind") || null,
    topic: p.get("topic") || null,
    label: p.get("label") || null,
    q: p.get("q") || null,
  });
  return json(listSaved(user.id, filters));
});

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "saved", { user: user.id });
  const body = await readJson(req, SaveItemSchema, 16 * 1024);
  const res = saveItem(user.id, body);
  return json(res, { status: res.created ? 201 : 200 });
});
