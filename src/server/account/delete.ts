import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { getProfile } from "@/server/queries";
import { computeFocusAreas } from "@/server/resume/focus";
import { matchRolePreset } from "@/lib/roles";

/**
 * Removes the stored resume: file name, extracted text, the parsed profile, and the resume coach's cached
 * review of it. Focus areas are recomputed from the role alone, so nothing read from the resume remains.
 * The profile itself (role, level, language) stays. Returns false when there was no resume.
 */
export function deleteResume(userId: string): boolean {
  const row = getProfile(userId);
  const had = Boolean(row.resume || row.resumeText || row.resumeFileName);
  const roleId = row.roleId ?? matchRolePreset(row.targetRole);
  db.transaction((tx) => {
    tx.update(schema.profiles)
      .set({
        resumeFileName: null,
        resumeText: null,
        resume: null,
        focusAreas: computeFocusAreas(null, roleId, row.experienceLevel),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(schema.profiles.userId, userId))
      .run();
    tx.delete(schema.resumeReviews).where(eq(schema.resumeReviews.userId, userId)).run();
  });
  return had;
}

/**
 * Permanently deletes the user and everything that belongs to them, in one transaction. Every table already
 * cascades from users (directly or via interviews / interview_items), but rows are removed explicitly too —
 * so this holds even on a connection without `foreign_keys = ON` — and a final sweep catches any table added
 * later with a user_id / interview_id / item_id column. Returns rows removed per table.
 */
export function deleteAccount(userId: string): Record<string, number> {
  const removed: Record<string, number> = {};
  const count = (table: string, n: number) => {
    if (n > 0) removed[table] = (removed[table] ?? 0) + n;
  };

  db.transaction((tx) => {
    const interviewIds = tx
      .select({ id: schema.interviews.id })
      .from(schema.interviews)
      .where(eq(schema.interviews.userId, userId))
      .all()
      .map((r) => r.id);
    const itemIds = interviewIds.length
      ? tx
          .select({ id: schema.interviewItems.id })
          .from(schema.interviewItems)
          .where(inArray(schema.interviewItems.interviewId, interviewIds))
          .all()
          .map((r) => r.id)
      : [];

    // per-user rows (some also point at items / interviews)
    const byUser = [
      ["saved_items", schema.savedItems],
      ["share_links", schema.shareLinks],
      ["review_marks", schema.reviewMarks],
      ["item_explanations", schema.itemExplanations],
      ["drill_attempts", schema.drillAttempts],
      ["resume_reviews", schema.resumeReviews],
      ["stories", schema.stories],
      ["onsite_loops", schema.onsiteLoops],
      ["prep_plans", schema.prepPlans],
      ["generated_items", schema.generatedItems],
      ["auth_sessions", schema.authSessions],
    ] as const;
    for (const [name, table] of byUser) count(name, tx.delete(table).where(eq(table.userId, userId)).run().changes);

    // per-interview rows, in chunks (SQLite caps bound parameters)
    const byInterview = [
      ["code_snapshots", schema.codeSnapshots],
      ["code_runs", schema.codeRuns],
      ["proctor_events", schema.proctorEvents],
      ["transcript_turns", schema.transcriptTurns],
      ["reports", schema.reports],
      ["interview_items", schema.interviewItems],
    ] as const;
    for (let i = 0; i < interviewIds.length; i += 500) {
      const ids = interviewIds.slice(i, i + 500);
      for (const [name, table] of byInterview) count(name, tx.delete(table).where(inArray(table.interviewId, ids)).run().changes);
    }

    // anything added to the schema later that still points at this user, their sessions or their items
    sweepUnknownTables(tx, userId, interviewIds, itemIds, count);

    count("interviews", tx.delete(schema.interviews).where(eq(schema.interviews.userId, userId)).run().changes);
    count("profiles", tx.delete(schema.profiles).where(eq(schema.profiles.userId, userId)).run().changes);
    count("users", tx.delete(schema.users).where(eq(schema.users.id, userId)).run().changes);
  });
  return removed;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const KNOWN = new Set([
  "users",
  "auth_sessions",
  "profiles",
  "interviews",
  "interview_items",
  "transcript_turns",
  "code_runs",
  "proctor_events",
  "generated_items",
  "reports",
  "prep_plans",
  "item_explanations",
  "stories",
  "onsite_loops",
  "review_marks",
  "share_links",
  "code_snapshots",
  "drill_attempts",
  "resume_reviews",
  "saved_items",
]);

function sweepUnknownTables(
  tx: Tx,
  userId: string,
  interviewIds: string[],
  itemIds: string[],
  count: (table: string, n: number) => void,
): void {
  const tables = tx
    .all<{ name: string }>(
      sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'`,
    )
    .map((t) => t.name)
    .filter((t) => !KNOWN.has(t));
  for (const name of tables) {
    const cols = new Set(tx.all<{ name: string }>(sql`SELECT name FROM pragma_table_info(${name})`).map((c) => c.name));
    const table = sql.identifier(name);
    if (cols.has("user_id")) count(name, tx.run(sql`DELETE FROM ${table} WHERE user_id = ${userId}`).changes);
    for (const [col, ids] of [
      ["interview_id", interviewIds],
      ["item_id", itemIds],
    ] as const) {
      if (!cols.has(col)) continue;
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500);
        count(
          name,
          tx.run(sql`DELETE FROM ${table} WHERE ${sql.identifier(col)} IN (${sql.join(chunk.map((id) => sql`${id}`), sql`, `)})`)
            .changes,
        );
      }
    }
  }
}
