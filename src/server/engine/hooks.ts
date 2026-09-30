import "server-only";
import { reconcilePlanTurns } from "@/server/agent";
import { errorMessage } from "./util";

/**
 * After a coding submit: let the interviewer re-judge "plan-phase" explanations against the final code
 * (voice agent's `reconcilePlanTurns`). Call via `after()`; never throws.
 */
export async function reconcileAfterCodingSubmit(interviewId: string, itemId: string): Promise<void> {
  try {
    await reconcilePlanTurns(interviewId, itemId);
  } catch (err) {
    console.warn(`[engine] reconcilePlanTurns failed for ${itemId}: ${errorMessage(err)}`);
  }
}
