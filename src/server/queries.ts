import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { notFound } from "./http";
import type { Interview, Profile, User } from "./db/schema";

/** Shared read helpers used across modules. Keep this file small and generic. */

export function getUserById(userId: string): User | undefined {
  return db.select().from(schema.users).where(eq(schema.users.id, userId)).get();
}

/** Profile row for a user (created at signup; recreated defensively if missing). */
export function getProfile(userId: string): Profile {
  const row = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  if (row) return row;
  db.insert(schema.profiles).values({ userId }).onConflictDoNothing().run();
  return db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get()!;
}

/** The interview if it belongs to the user, else 404. */
export function getOwnedInterview(userId: string, interviewId: string): Interview {
  const row = db
    .select()
    .from(schema.interviews)
    .where(and(eq(schema.interviews.id, interviewId), eq(schema.interviews.userId, userId)))
    .get();
  if (!row) throw notFound("Interview not found");
  return row;
}
