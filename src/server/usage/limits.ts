import "server-only";
import { BUDGETS, RULES, type BudgetName, type Dimension, type RuleName } from "@/server/ratelimit";

/**
 * Read-only view of the in-memory counters in src/server/ratelimit.ts. That module keeps its state on
 * `globalThis.__pmRateLimit` (shared by every copy of the module in the process, including the voice relay)
 * and exports no reader for fixed windows, so this mirrors its key format:
 *   budgets  `budget:<name>:user:<userId>` · `budget:<name>:global`
 *   rules    `<rule>:<dimension>:<key>` (key "*" for the global dimension, others cut to 200 chars)
 * Nothing here writes. If the store is missing or shaped differently, everything reads as unused.
 * Counts are per process and start again on restart — good for "today, roughly", not for accounting.
 */

interface Win {
  start: number;
  n: number;
  window: number;
}

export interface WindowUsage {
  used: number;
  limit: number;
  /** epoch ms when the current window ends; null when nothing is counted right now */
  resetsAt: number | null;
}

function windowsMap(): Map<string, unknown> | null {
  const store = (globalThis as { __pmRateLimit?: { windows?: unknown } }).__pmRateLimit;
  return store?.windows instanceof Map ? (store.windows as Map<string, unknown>) : null;
}

function isWin(v: unknown): v is Win {
  if (typeof v !== "object" || v === null) return false;
  const w = v as Record<string, unknown>;
  return typeof w.start === "number" && typeof w.n === "number" && typeof w.window === "number";
}

/** The live (unexpired) window stored under `id`, if any. */
function live(id: string, now: number): Win | null {
  const w = windowsMap()?.get(id);
  return isWin(w) && now - w.start < w.window ? w : null;
}

function readWindow(id: string, limit: number, now: number): WindowUsage {
  const w = live(id, now);
  return { used: w ? Math.max(0, w.n) : 0, limit, resetsAt: w ? w.start + w.window : null };
}

/** One user's (or the process-wide) use of a daily budget. */
export function budgetUsage(name: BudgetName, who: { userId: string } | "global", now = Date.now()): WindowUsage {
  const spec = BUDGETS[name];
  return who === "global"
    ? readWindow(`budget:${name}:global`, spec.global, now)
    : readWindow(`budget:${name}:user:${who.userId}`, spec.user, now);
}

/** Use of a rule's daily window (e.g. interviewCreate per user); null when the rule has no such window. */
export function ruleWindowUsage(rule: RuleName, dim: Dimension, key: string, now = Date.now()): WindowUsage | null {
  const windows = (RULES[rule] as { windows?: Partial<Record<Dimension, { limit: number }>> }).windows;
  const spec = windows?.[dim];
  if (!spec) return null;
  const k = dim === "global" ? "*" : key.slice(0, 200);
  return readWindow(`${rule}:${dim}:${k}`, spec.limit, now);
}

/** How many users have used their whole personal allowance of a budget in the current window. */
export function usersAtBudgetCap(name: BudgetName, now = Date.now()): number {
  const map = windowsMap();
  if (!map) return 0;
  const prefix = `budget:${name}:user:`;
  const cap = BUDGETS[name].user;
  let n = 0;
  for (const [id, w] of map) {
    // voice budgets are charged in chunks, so "at the cap" means nothing meaningful is left
    if (id.startsWith(prefix) && isWin(w) && now - w.start < w.window && w.n >= cap * 0.995) n++;
  }
  return n;
}

/** Same count for a rule's per-user window (e.g. people who started all of today's sessions). */
export function usersAtRuleCap(rule: RuleName, now = Date.now()): number {
  const map = windowsMap();
  const spec = (RULES[rule] as { windows?: Partial<Record<Dimension, { limit: number }>> }).windows?.user;
  if (!map || !spec) return 0;
  const prefix = `${rule}:user:`;
  let n = 0;
  for (const [id, w] of map) {
    if (id.startsWith(prefix) && isWin(w) && now - w.start < w.window && w.n >= spec.limit) n++;
  }
  return n;
}
