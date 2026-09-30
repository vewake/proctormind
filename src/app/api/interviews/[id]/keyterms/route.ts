import { and, desc, eq } from "drizzle-orm";
import { requireUser } from "@/server/auth";
import { db, schema } from "@/server/db";
import { json, rateLimit, route } from "@/server/http";
import { matchRolePreset } from "@/lib/roles";
import { getOwnedInterview, getProfile } from "@/server/queries";
import { focusAreasFor } from "@/server/resume/focus";
import { buildKeyterms } from "@/server/voice/keyterms";

/**
 * GET /api/interviews/:id/keyterms?itemId=… → {keyterms: string[]}
 * Boosted STT vocabulary for Deepgram Flux (sent by the client as a `Configure` message): the current
 * question's technical terms, the candidate's resume names, the role's jargon and base CS terms.
 */
export const GET = route(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  rateLimit(req, "keyterms", { user: user.id });
  const interview = getOwnedInterview(user.id, id);
  const itemId = new URL(req.url).searchParams.get("itemId");
  const item =
    (itemId
      ? db
          .select()
          .from(schema.interviewItems)
          .where(and(eq(schema.interviewItems.id, itemId), eq(schema.interviewItems.interviewId, interview.id)))
          .get()
      : undefined) ??
    db
      .select()
      .from(schema.interviewItems)
      .where(eq(schema.interviewItems.interviewId, interview.id))
      .orderBy(desc(schema.interviewItems.seq))
      .get();
  const profile = getProfile(user.id);

  let itemInput: { title: string; topics: string[]; text: string } | null = null;
  if (item) {
    const c = item.content;
    const text =
      c.kind === "coding"
        ? [c.statement, c.inputFormat, c.outputFormat, ...c.constraints].join("\n")
        : c.kind === "mcq"
          ? [c.prompt, ...c.options].join("\n")
          : c.prompt;
    itemInput = { title: c.title, topics: c.topics, text };
  }

  // the interview's role (a per-session override may differ from the profile's)
  const roleId = interview.roleId ?? matchRolePreset(interview.targetRole || profile.targetRole);
  const profileRole = profile.roleId ?? matchRolePreset(profile.targetRole);
  const focusAreas =
    roleId === profileRole ? profile.focusAreas : focusAreasFor(profile.resume ?? null, roleId, profile.experienceLevel);

  const keyterms = buildKeyterms({ item: itemInput, resume: profile.resume, roleId, focusAreas });
  return json({ keyterms }, { headers: { "Cache-Control": "private, max-age=30" } });
});
