import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, lt, ne } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { hashToken } from "@/server/auth";
import { config } from "@/server/config";
import type { DeviceSession } from "@/components/account/types";

/**
 * Signed-in devices = the user's auth_sessions rows. The row id is sha256(cookie token); it never leaves the
 * server — the client sees a second, one-way handle derived from it.
 */

/** The stored id (sha256 of the cookie token) of the session making this request, or null. */
export async function currentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(config.auth.cookieName)?.value;
  return token ? hashToken(token) : null;
}

/** Opaque, stable handle for a session row (safe to show and post back). */
export function sessionHandle(sessionId: string): string {
  return crypto.createHash("sha256").update(`pm-device:${sessionId}`).digest("base64url").slice(0, 22);
}

/** Live sessions for the user, this device first, then newest first. Drops the user's expired rows. */
export function listSessions(userId: string, currentId: string | null): DeviceSession[] {
  const now = new Date().toISOString();
  db.delete(schema.authSessions)
    .where(and(eq(schema.authSessions.userId, userId), lt(schema.authSessions.expiresAt, now)))
    .run();
  return db
    .select()
    .from(schema.authSessions)
    .where(eq(schema.authSessions.userId, userId))
    .all()
    .map((s) => ({ id: sessionHandle(s.id), createdAt: s.createdAt, expiresAt: s.expiresAt, current: s.id === currentId }))
    .sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt.localeCompare(a.createdAt));
}

/** Signs out every session of the user except `keepId` (all of them when null). Returns how many ended. */
export function revokeOtherSessions(userId: string, keepId: string | null): number {
  const where = keepId
    ? and(eq(schema.authSessions.userId, userId), ne(schema.authSessions.id, keepId))
    : eq(schema.authSessions.userId, userId);
  return db.delete(schema.authSessions).where(where).run().changes;
}

/**
 * Signs out one of the user's sessions by its handle. Only the user's own rows are considered, and the
 * current session is refused (use sign out for that). Returns false when no such session.
 */
export function revokeSession(userId: string, handle: string, currentId: string | null): boolean {
  const target = db
    .select({ id: schema.authSessions.id })
    .from(schema.authSessions)
    .where(eq(schema.authSessions.userId, userId))
    .all()
    .find((s) => s.id !== currentId && sessionHandle(s.id) === handle);
  if (!target) return false;
  return (
    db
      .delete(schema.authSessions)
      .where(and(eq(schema.authSessions.id, target.id), eq(schema.authSessions.userId, userId)))
      .run().changes > 0
  );
}
