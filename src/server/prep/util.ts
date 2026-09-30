import "server-only";
import { cookies } from "next/headers";
import { takeBudget } from "@/server/ratelimit";
import { tooManyRequests } from "@/server/http";
import { canonicalTimeZone, localDate } from "@/server/progress/dates";

/** Shared helpers for the prep module: local dates, small burst limits, clamps. */

export const DAY_MS = 86_400_000;

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
export const round = (x: number, digits = 0) => {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
};

// ───────────────────────────── time zone / local dates ─────────────────────────────

/** Cookie the prep pages set from the browser (Intl time zone) so "today" matches the user's day. */
export const TZ_COOKIE = "pm-tz";

/** The user's IANA time zone (canonical, from the cookie), else UTC. Works in server components and route handlers. */
export async function userTimeZone(): Promise<string> {
  try {
    return canonicalTimeZone((await cookies()).get(TZ_COOKIE)?.value) ?? "UTC";
  } catch {
    return "UTC";
  }
}

/** YYYY-MM-DD of `at` in `tz` (shared, cached formatters). */
export { localDate };

/** Calendar arithmetic on YYYY-MM-DD strings (time-zone free). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d) + n * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday for a YYYY-MM-DD date. */
export function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dayLabel(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  const [, m, d] = date.split("-").map(Number);
  return diff > 0 && diff < 7 ? `${WEEKDAY_SHORT[weekday(date)]} ${d}` : `${MONTH_SHORT[m - 1]} ${d}`;
}

export function prettyDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${MONTH_SHORT[m - 1]} ${d}, ${y}`;
}

// ───────────────────────────── limits ─────────────────────────────

const g = globalThis as unknown as { __pmPrepBuckets?: Map<string, { tokens: number; at: number }> };
const buckets = (g.__pmPrepBuckets ??= new Map());

/**
 * Burst limit for prep AI calls (explanations, story drafts/feedback, job-description reading, debriefs) plus
 * the shared daily generation budget. Throws a friendly 429.
 */
export function spendAi(userId: string, what: string, opts: { burst?: number; everyMs?: number } = {}): void {
  const burst = opts.burst ?? 6;
  const every = opts.everyMs ?? 20_000;
  const key = `${what}:${userId}`;
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: burst, at: now };
  b.tokens = Math.min(burst, b.tokens + (now - b.at) / every);
  b.at = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    throw tooManyRequests("You're going a little fast — give it a few seconds and try again.", (1 - b.tokens) * (every / 1000));
  }
  b.tokens -= 1;
  buckets.set(key, b);
}

/** Daily AI budget shared with question generation. False when used up (callers fall back to templates). */
export function aiBudget(userId: string): boolean {
  return takeBudget("genOther", userId, 1);
}

/** Collapse whitespace and cap a string. */
export function clip(s: string | null | undefined, n: number): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
}
