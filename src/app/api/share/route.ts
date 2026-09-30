import { z } from "zod";
import { requireUser } from "@/server/auth";
import { badRequest, json, rateLimit, readJson, route } from "@/server/http";
import { createShareLink, listShareLinks } from "@/server/progress/share";
import type { CreateShareRequest } from "@/lib/progress";

/**
 * POST /api/share { interviewId, options: ShareOptions, expiresInDays? } → CreateShareResponse
 *   Creates a read-only link to a finished report (owner only; ≤ 10 live links per report). The token is in
 *   the returned url/path only — it can't be recovered later.
 * GET /api/share?interviewId= → { links: ShareLinkView[] }  (the owner's live and expired links, not revoked)
 */

const Body = z
  .object({
    interviewId: z.string().min(1).max(64),
    options: z.object({ hideTranscript: z.boolean(), hideCode: z.boolean(), anonymous: z.boolean() }).strict(),
    expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  })
  .strict();

/** The origin the owner reached us on (the same hosts the CSRF check trusts). */
function originOf(req: Request): string {
  const url = new URL(req.url);
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host).split(",")[0].trim();
  const proto = (req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")).split(",")[0].trim();
  return `${proto === "https" ? "https" : "http"}://${host}`;
}

export const POST = route(async (req: Request) => {
  const user = await requireUser();
  rateLimit(req, "share", { user: user.id });
  const body: CreateShareRequest = await readJson(req, Body, 4 * 1024);
  return json(createShareLink(user.id, body, originOf(req)), { status: 201 });
});

export const GET = route(async (req: Request) => {
  const user = await requireUser();
  const interviewId = new URL(req.url).searchParams.get("interviewId");
  if (!interviewId || interviewId.length > 64) throw badRequest("interviewId is required");
  return json({ links: listShareLinks(user.id, interviewId) });
});
