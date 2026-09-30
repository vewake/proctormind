import { requireUser } from "@/server/auth";
import { settleActiveItem } from "@/server/engine";
import { json, route } from "@/server/http";
import { getOwnedInterview } from "@/server/queries";
import { completeInterview, ensureReport } from "@/server/report";

/** How long the request waits for the report before returning; the build continues in the background. */
const WAIT_MS = 15_000;

/**
 * POST /api/interviews/:id/finish → { ok: true }
 * Marks the interview completed, then builds + stores the report. Idempotent. The current item is settled
 * first (a spoken conceptual answer is graded, an answered practice item keeps its best attempt); anything else
 * still open is skipped. If the build fails it is retried lazily by GET /report or the report page.
 */
export const POST = route(async (_req: Request, ctx: RouteContext<"/api/interviews/[id]/finish">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const interview = getOwnedInterview(user.id, id);
  if (interview.status === "active") await settleActiveItem(interview);
  completeInterview(interview);

  const build = ensureReport(id).then(
    () => "ready" as const,
    (err: unknown) => {
      console.error(`[report] build for ${id} failed (will retry lazily):`, err);
      return "failed" as const;
    },
  );
  const state = await Promise.race([
    build,
    new Promise<"pending">((resolve) => setTimeout(() => resolve("pending"), WAIT_MS)),
  ]);
  return json({ ok: true, report: state });
});
