/**
 * Account & privacy: shapes shared by the /account page, its components and /api/account/*.
 * Client-safe (no server imports); the server module src/server/account re-uses these.
 */

/**
 * One place the user is signed in (an auth session). `id` is an opaque handle derived from the session row —
 * never the cookie token or its stored hash — so it can be shown and posted back safely.
 */
export interface DeviceSession {
  id: string;
  createdAt: string;
  expiresAt: string;
  /** the browser making this request */
  current: boolean;
}

export interface AccountView {
  name: string;
  email: string;
  createdAt: string;
  /** null when no resume is stored */
  resume: { fileName: string | null; updatedAt: string } | null;
  sessions: DeviceSession[];
}

/** POST /api/account/password → */
export interface ChangePasswordResponse {
  ok: true;
  /** other sessions that were signed out */
  signedOut: number;
  sessions: DeviceSession[];
}

/** GET /api/account/sessions, DELETE /api/account/sessions[/:id] → */
export interface SessionsResponse {
  sessions: DeviceSession[];
  /** sessions removed by a DELETE */
  signedOut?: number;
}

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 200;

/** What to type to confirm deleting the account (the account email also works). */
export const DELETE_PHRASE = "delete my account";

/** True when the typed confirmation is the delete phrase or the account's email (case and spaces ignored). */
export function confirmsDeletion(typed: string, email: string): boolean {
  const t = typed.trim().replace(/\s+/g, " ").toLowerCase();
  return t.length > 0 && (t === DELETE_PHRASE || t === email.trim().toLowerCase());
}

/** Client-side mirror of the server's new-password rules; null when fine. */
export function newPasswordProblem(current: string, next: string): string | null {
  if (next.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (next.trim().length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} non-space characters.`;
  if (next.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  if (next === current) return "Pick a password that's different from your current one.";
  return null;
}

/** proctormind-export-YYYY-MM-DD.json (UTC date). */
export function exportFileName(now: Date = new Date()): string {
  return `proctormind-export-${now.toISOString().slice(0, 10)}.json`;
}
