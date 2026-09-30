import { requireUser } from "@/server/auth";
import { HttpError, json, rateLimit, readJson, route } from "@/server/http";
import { canGenerate, formatContext } from "@/server/formats/context";
import { debugSummary } from "@/server/formats/debug";
import { reviewSummary } from "@/server/formats/review";
import { DebugGenerateSchema } from "@/server/formats/schemas";
import { putGenerated, singleFlight } from "@/server/formats/store";
import { generateDebugTask, generateReviewTask } from "@/server/generator/debug";

/**
 * POST /api/labs/debug/generate { kind: "debug" | "review", difficulty?, language? }
 *   → { task: DebugTaskSummary } | { review: ReviewTaskSummary }
 * Debug exercises are verified in the sandbox (budget genCoding, ~30–90 s); reviews are validated
 * structurally (budget genOther, ~15–40 s).
 */
export const POST = route(async (req) => {
  const user = await requireUser();
  rateLimit(req, "labGenerate", { user: user.id });
  const body = await readJson(req, DebugGenerateSchema, 4 * 1024);
  const ctx = formatContext(user.id, body.difficulty);
  if (body.kind === "review") {
    return singleFlight(user.id, "review", async () => {
      const gate = await canGenerate(user.id, "genOther", false);
      if (!gate.ok) throw new HttpError(503, gate.message);
      const res = await generateReviewTask(ctx);
      if (!res.ok) throw new HttpError(502, res.message);
      putGenerated(user.id, "review", res.item);
      return json({ review: reviewSummary(res.item) });
    });
  }
  return singleFlight(user.id, "debug", async () => {
    const gate = await canGenerate(user.id, "genCoding", true);
    if (!gate.ok) throw new HttpError(503, gate.message);
    const res = await generateDebugTask(ctx, { language: body.language });
    if (!res.ok) throw new HttpError(502, res.message);
    putGenerated(user.id, "debug", res.item);
    return json({ task: debugSummary(res.item) });
  });
});
