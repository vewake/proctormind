import "server-only";
import { takeBudget } from "../ratelimit";
import type { GeneratedKind } from "./types";
import { log } from "./util";

/**
 * Daily per-user (and process-wide) cap on AI question generation — the costliest background work: every
 * generated coding problem is several LLM calls plus sandbox runs. Over budget, generation quietly
 * returns nothing and the engine serves the curated bank instead. Limits live in src/server/ratelimit.ts.
 */
const warned = new Set<string>();

export function spendGeneration(userId: string, kind: GeneratedKind): boolean {
  const budget = kind === "coding" ? "genCoding" : "genOther";
  if (takeBudget(budget, userId)) return true;
  const key = `${userId}:${budget}:${new Date().toISOString().slice(0, 10)}`;
  if (!warned.has(key)) {
    warned.add(key);
    log(`user ${userId} reached the daily ${budget} budget — serving the curated bank instead`);
  }
  return false;
}
