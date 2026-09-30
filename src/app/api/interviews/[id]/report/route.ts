import { requireUser } from "@/server/auth";
import { conflict, json, route } from "@/server/http";
import { getOwnedInterview } from "@/server/queries";
import { presentReport } from "@/components/report/present";
import { ensureReport, getPresentContext } from "@/server/report";

/**
 * GET /api/interviews/:id/report → { report: InterviewReport }
 * Returns the stored report, building it on demand for finished interviews. 409 while still in progress.
 * The prose gets the same presentation pass as the report page (account name, plain language).
 */
export const GET = route(async (_req: Request, ctx: RouteContext<"/api/interviews/[id]/report">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const interview = getOwnedInterview(user.id, id);
  if (interview.status === "active") throw conflict("The interview is still in progress");
  const report = await ensureReport(id);
  const context = getPresentContext(id, user.id, report.items.map((i) => i.itemId));
  return json({ report: presentReport(report, context) });
});
