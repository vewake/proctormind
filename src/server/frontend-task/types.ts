import "server-only";
import type { FrontendFiles, FrontendTask } from "@/lib/frontend-task";

/** A task with its answer key. `reference` only leaves the server through the reveal route. */
export interface FrontendTaskSpec extends FrontendTask {
  reference: FrontendFiles;
  /** test name → a nudge for when that test fails (used by the tip when the reviewer is unavailable) */
  hints: Record<string, string>;
  /** what to try once everything passes */
  stretch: string;
}
