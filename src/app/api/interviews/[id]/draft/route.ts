import { requireUser } from "@/server/auth";
import { recordCodeSnapshot } from "@/server/coaching/snapshots";
import { saveDraft } from "@/server/engine";
import { DraftSchema } from "@/server/engine/schemas";
import { json, readJson, route } from "@/server/http";

export const POST = route(async (req, ctx: RouteContext<"/api/interviews/[id]/draft">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const body = await readJson(req, DraftSchema);
  saveDraft(user.id, id, body);
  // editor history for the session replay (throttled; only for this interview's active coding item)
  if (body.draft.kind === "coding") recordCodeSnapshot(id, body.itemId, body.draft.language, body.draft.code);
  return json({ ok: true });
});
