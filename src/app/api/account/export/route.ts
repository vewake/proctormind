import { requireUser } from "@/server/auth";
import { forbidden, notFound, route } from "@/server/http";
import { exportStream, hasAccount } from "@/server/account/export";
import { limitExport } from "@/server/account/limits";
import { exportFileName } from "@/components/account/types";

/**
 * GET /api/account/export → proctormind-export-YYYY-MM-DD.json (attachment), streamed. 3 an hour.
 * Only same-origin requests: a cross-site link can't start a download or burn the hourly allowance.
 */
export const GET = route(async (req) => {
  const user = await requireUser();
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") throw forbidden("Open your account page to download your data.");
  if (!hasAccount(user.id)) throw notFound("Account not found");
  limitExport(user.id);
  return new Response(exportStream(user.id), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFileName()}"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
