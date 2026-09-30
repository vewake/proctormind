import "server-only";
import { rateLimit, tooManyRequests } from "@/server/http";

/**
 * Limits for the account routes. Password checks share the sign-in rule (per account + per network), so a
 * guess costs the same whether it's made at /login or here. On top of that, local fixed windows cap password
 * checks per user per day and data exports per hour. Local until dedicated `accountPassword` /
 * `accountExport` rules land in src/server/ratelimit.ts.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Win {
  start: number;
  n: number;
}

const g = globalThis as unknown as { __pmAccountWindows?: Map<string, Win> };
const windows = (g.__pmAccountWindows ??= new Map());

function take(key: string, limit: number, windowMs: number, message: (retryMin: number) => string): void {
  const now = Date.now();
  if (windows.size > 20_000) for (const [k, w] of windows) if (now - w.start >= DAY) windows.delete(k);
  const w = windows.get(key);
  if (w && now - w.start < windowMs) {
    if (w.n >= limit) {
      const retrySec = (w.start + windowMs - now) / 1000;
      throw tooManyRequests(message(Math.max(1, Math.ceil(retrySec / 60))), retrySec);
    }
    w.n += 1;
  } else {
    windows.set(key, { start: now, n: 1 });
  }
}

const minutes = (n: number) => (n < 90 ? `${n} minute${n === 1 ? "" : "s"}` : `${Math.ceil(n / 60)} hours`);

/** Before checking the account password (change password, delete account). Throws a friendly 429. */
export function limitPasswordCheck(req: Request, user: { id: string; email: string }): void {
  rateLimit(req, "login", { account: user.email });
  take(`pw:${user.id}`, 20, DAY, (m) => `Too many password attempts today. Please try again in about ${minutes(m)}.`);
}

/** Data exports: 3 an hour per user. */
export function limitExport(userId: string): void {
  take(`export:${userId}`, 3, HOUR, (m) => `You've downloaded your data a few times already. Try again in about ${minutes(m)}.`);
}

/** Light writes (sign out other devices, delete the resume). */
export function limitAccountWrite(req: Request, userId: string): void {
  rateLimit(req, "profile", { user: userId });
}
