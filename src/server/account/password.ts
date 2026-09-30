import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { hashPassword, verifyPassword } from "@/server/auth";
import { HttpError } from "@/server/http";
import type { User } from "@/server/db/schema";

/** The account password is wrong (400, not 401: the session itself is fine). */
export const wrongPassword = (msg = "That password isn't right.") => new HttpError(400, msg);

/** Throws `wrongPassword` unless `password` is the user's current password (constant-time compare). */
export async function assertPassword(user: Pick<User, "passwordHash">, password: string, msg?: string): Promise<void> {
  if (!(await verifyPassword(password, user.passwordHash))) throw wrongPassword(msg);
}

/**
 * Change the password after checking the current one, then sign out every other session of the user
 * (`keepSessionId` — the device making the change — stays signed in). Returns how many sessions ended.
 * Callers validate the new password's shape and rate limit first.
 */
export async function changePassword(
  user: Pick<User, "id" | "passwordHash">,
  currentPassword: string,
  newPassword: string,
  keepSessionId: string | null,
): Promise<{ signedOut: number }> {
  await assertPassword(user, currentPassword, "Your current password isn't right.");
  const passwordHash = await hashPassword(newPassword);
  const signedOut = db.transaction((tx) => {
    tx.update(schema.users).set({ passwordHash }).where(eq(schema.users.id, user.id)).run();
    const others = keepSessionId
      ? and(eq(schema.authSessions.userId, user.id), ne(schema.authSessions.id, keepSessionId))
      : eq(schema.authSessions.userId, user.id);
    return tx.delete(schema.authSessions).where(others).run().changes;
  });
  return { signedOut };
}
