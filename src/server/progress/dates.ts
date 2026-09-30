import "server-only";
import { cookies } from "next/headers";
import { DEFAULT_WEEK_GOAL, WEEK_GOALS, WEEK_GOAL_COOKIE } from "@/lib/progress";

/**
 * Local-date helpers for streaks and "today". The browser writes its IANA time zone into the `pm-tz` cookie
 * (TimeZoneSync, shared with the prep pages) so a day means the user's day; UTC until it has.
 */

export const DAY_MS = 86_400_000;
export const TZ_COOKIE = "pm-tz";

/**
 * The cookie's zone in canonical form ("asia/KOLKATA" → "Asia/Kolkata"), or null for anything that isn't one.
 * The cookie is user input: only canonical names may reach the formatter cache below.
 */
export function canonicalTimeZone(tz: string | undefined): string | null {
  if (!tz || tz.length > 64 || !/^[A-Za-z0-9_+\-/:]+$/.test(tz)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** The user's time zone and weekly goal from cookies (server components and route handlers). */
export async function userPrefs(): Promise<{ tz: string; weekGoal: number }> {
  try {
    const jar = await cookies();
    const goal = Number(jar.get(WEEK_GOAL_COOKIE)?.value);
    return {
      tz: canonicalTimeZone(jar.get(TZ_COOKIE)?.value) ?? "UTC",
      weekGoal: (WEEK_GOALS as readonly number[]).includes(goal) ? goal : DEFAULT_WEEK_GOAL,
    };
  } catch {
    return { tz: "UTC", weekGoal: DEFAULT_WEEK_GOAL };
  }
}

/** one formatter per zone, capped (oldest dropped) so no input can grow it without bound */
const formatters = new Map<string, Intl.DateTimeFormat>();
const MAX_FORMATTERS = 64;

/** YYYY-MM-DD of `at` in `tz`. */
export function localDate(at: Date | string | number, tz: string): string {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    if (formatters.size >= MAX_FORMATTERS) formatters.delete(formatters.keys().next().value as string);
    formatters.set(tz, f);
  }
  return f.format(at instanceof Date ? at : new Date(at)); // en-CA formats as YYYY-MM-DD
}

/** Calendar arithmetic on YYYY-MM-DD strings (time-zone free). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`. */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY_MS);
}

/** The Monday on or before `date`. */
export function weekStart(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

/** Days since 1970-01-01 (for deterministic daily rotations). */
export function dayNumber(date: string): number {
  return daysBetween("1970-01-01", date);
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function weekdayShort(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}
