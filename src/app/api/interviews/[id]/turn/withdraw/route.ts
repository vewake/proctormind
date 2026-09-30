import { and, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/server/auth";
import { db, schema } from "@/server/db";
import { json, readJson, route } from "@/server/http";
import { getOwnedInterview } from "@/server/queries";

/**
 * POST /api/interviews/:id/turn/withdraw {ids} → {ok, removed}
 * Removes a speculative exchange the candidate never heard: the reply was started on Flux EagerEndOfTurn
 * and finished streaming, but the candidate then kept talking (TurnResumed). Only recent candidate /
 * interviewer rows of this interview can be withdrawn.
 */
const bodySchema = z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(4) });

export const POST = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const interview = getOwnedInterview(user.id, id);
  const { ids } = await readJson(req, bodySchema);
  const since = new Date(Date.now() - 5 * 60_000).toISOString();
  const res = db
    .delete(schema.transcriptTurns)
    .where(
      and(
        eq(schema.transcriptTurns.interviewId, interview.id),
        inArray(schema.transcriptTurns.id, ids),
        inArray(schema.transcriptTurns.role, ["candidate", "interviewer"]),
        gte(schema.transcriptTurns.createdAt, since),
      ),
    )
    .run();
  return json({ ok: true, removed: res.changes });
});
