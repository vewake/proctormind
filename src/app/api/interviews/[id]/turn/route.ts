import { requireUser } from "@/server/auth";
import { rateLimit, readJson, route } from "@/server/http";
import { getOwnedInterview } from "@/server/queries";
import { agentTurnRequestSchema, runAgentTurn, SSE_HEADERS } from "@/server/agent";

/**
 * POST /api/interviews/:id/turn — AgentTurnRequest → text/event-stream of AgentStreamEvent
 * (`data: <json>\n\n`): delta… → done, or a single skip, or error.
 */
export const POST = route(async (req: Request, ctx: RouteContext<"/api/interviews/[id]/turn">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const interview = getOwnedInterview(user.id, id);
  rateLimit(req, "turn", { user: user.id, interview: interview.id });
  const body = await readJson(req, agentTurnRequestSchema);
  const { stream } = runAgentTurn(user, interview, body, req.signal);
  return new Response(stream, { headers: SSE_HEADERS });
});
