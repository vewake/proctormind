import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { newId } from "@/server/auth";
import { conflict, notFound } from "@/server/http";
import { topicsForItem } from "@/server/prep/mastery";
import { matchRolePreset, practiceTopic } from "@/lib/roles";
import { practiceDifficultyFor, practiceHref } from "@/lib/prep";
import {
  SAVED_LABELS_MAX,
  SAVED_LABEL_MAX_LEN,
  SAVED_NOTE_MAX,
  SAVED_STATUS_MAX_IDS,
  filterSaved,
  normalizeLabels,
  normalizeNote,
  reportItemHref,
  savedFacets,
  type SaveItemRequest,
  type SaveItemResponse,
  type SavedFilters,
  type SavedItemView,
  type SavedListResponse,
  type SavedMark,
  type UpdateSavedRequest,
} from "@/lib/saved";
import type { Difficulty, ItemKind } from "@/lib/types";

/**
 * Saved questions & notes: a per-user bookmark on one interview item, with a personal note and labels
 * (saved_items). Only CLOSED items (submitted / skipped) can be saved, and only once the session is over —
 * except untimed practice, where finished questions can be saved mid-session. Views carry the question's
 * title and result only; the prompt, answers and tests stay behind /review (which has its own checks).
 */

// ───────────────────────────── validation ─────────────────────────────

const ID = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "invalid id");
const Label = z
  .string()
  .trim()
  .min(1, "labels can't be empty")
  .max(SAVED_LABEL_MAX_LEN, `labels are at most ${SAVED_LABEL_MAX_LEN} characters`)
  .regex(/^[^\p{C}]+$/u, "labels can't contain control characters");
const Labels = z.array(Label).max(SAVED_LABELS_MAX, `at most ${SAVED_LABELS_MAX} labels`);
const Note = z.string().max(SAVED_NOTE_MAX, `notes are at most ${SAVED_NOTE_MAX} characters`);

export const SaveItemSchema = z
  .object({ itemId: ID, interviewId: ID.optional(), note: Note.optional(), labels: Labels.optional() })
  .strict();

export const UpdateSavedSchema = z
  .object({ note: Note.optional(), labels: Labels.optional() })
  .strict()
  .refine((p) => p.note !== undefined || p.labels !== undefined, "nothing to update");

export const SavedFiltersSchema = z.object({
  kind: z.enum(["coding", "mcq", "conceptual"]).nullish(),
  topic: z.string().max(40).nullish(),
  label: z.string().max(SAVED_LABEL_MAX_LEN).nullish(),
  q: z.string().max(100).nullish(),
});

/** "a,b,c" → unique valid ids (≤ SAVED_STATUS_MAX_IDS); throws a ZodError on junk. */
export function parseItemIds(raw: string | null): string[] {
  const ids = [...new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
  return z.array(ID).max(SAVED_STATUS_MAX_IDS, `at most ${SAVED_STATUS_MAX_IDS} ids`).parse(ids);
}

// ───────────────────────────── views ─────────────────────────────

const itemCols = {
  id: schema.interviewItems.id,
  seq: schema.interviewItems.seq,
  kind: schema.interviewItems.kind,
  difficulty: schema.interviewItems.difficulty,
  status: schema.interviewItems.status,
  score: schema.interviewItems.score,
  content: schema.interviewItems.content,
  evaluation: schema.interviewItems.evaluation,
  assist: schema.interviewItems.assist,
  startedAt: schema.interviewItems.startedAt,
  submittedAt: schema.interviewItems.submittedAt,
};
const interviewCols = {
  id: schema.interviews.id,
  mode: schema.interviews.mode,
  status: schema.interviews.status,
  roleId: schema.interviews.roleId,
  targetRole: schema.interviews.targetRole,
  engineState: schema.interviews.engineState,
};

function savedQuery(userId: string, extra?: ReturnType<typeof eq>) {
  return db
    .select({ saved: schema.savedItems, item: itemCols, interview: interviewCols })
    .from(schema.savedItems)
    .innerJoin(
      schema.interviewItems,
      and(
        eq(schema.interviewItems.id, schema.savedItems.itemId),
        eq(schema.interviewItems.interviewId, schema.savedItems.interviewId),
      ),
    )
    .innerJoin(
      schema.interviews,
      and(eq(schema.interviews.id, schema.savedItems.interviewId), eq(schema.interviews.userId, schema.savedItems.userId)),
    )
    .where(
      and(
        eq(schema.savedItems.userId, userId),
        // defence in depth: an active item's content never goes out through this path
        ne(schema.interviewItems.status, "active"),
        extra,
      ),
    )
    .orderBy(desc(schema.savedItems.createdAt));
}

type Row = ReturnType<ReturnType<typeof savedQuery>["all"]>[number];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Practice topic the engine logged for this slot (practice sessions), if any. */
function loggedTopic(engineState: unknown, seq: number): string | null {
  const engine = isRecord(engineState) ? engineState.engine : null;
  const selections = isRecord(engine) && Array.isArray(engine.selections) ? engine.selections : [];
  for (const s of selections) {
    if (isRecord(s) && s.seq === seq && typeof s.topic === "string" && s.topic) return s.topic;
  }
  return null;
}

function resultOf(kind: ItemKind, status: string, score: number | null, row: Row["item"]): SavedItemView["result"] {
  if (status === "skipped") return { label: "Skipped", tone: "neutral" };
  if (score == null) return { label: "Not scored", tone: "neutral" };
  if (kind === "mcq") return score >= 70 ? { label: "Correct", tone: "success" } : { label: "Incorrect", tone: "danger" };
  if (score >= 70) return { label: kind === "coding" ? "Solved" : "Strong answer", tone: "success" };
  // the score is capped once the solution / model answer was seen first — not a miss, just not solo
  if (row.assist?.solution || row.assist?.keyPoints) return { label: "With solution", tone: "neutral" };
  if (score >= 40) return { label: "Partly", tone: "warning" };
  return { label: "Not yet", tone: "danger" };
}

function toView(r: Row): SavedItemView {
  const { saved, item, interview } = r;
  const c = item.content;
  const [topicId = null] = topicsForItem({
    kind: item.kind,
    topics: c.topics ?? [],
    category: c.kind === "mcq" ? c.category : null,
    loggedTopic: loggedTopic(interview.engineState, item.seq),
  });
  const difficulty = Math.min(5, Math.max(1, Math.round(item.difficulty))) as Difficulty;
  const status = item.status === "skipped" ? "skipped" : "submitted";
  const score = status === "skipped" || item.score == null ? null : Math.round(item.score * 100);
  const roleId = interview.roleId ?? matchRolePreset(interview.targetRole);
  return {
    id: saved.id,
    itemId: item.id,
    interviewId: interview.id,
    title: c.title,
    kind: item.kind,
    difficulty,
    topicId,
    topicLabel: topicId ? (practiceTopic(topicId)?.label ?? null) : null,
    mode: interview.mode,
    roleId,
    answeredAt: item.submittedAt ?? item.startedAt,
    savedAt: saved.createdAt,
    updatedAt: saved.updatedAt,
    status,
    score,
    result: resultOf(item.kind, status, score, item),
    note: saved.note,
    labels: saved.labels ?? [],
    links: {
      review: `/review/${encodeURIComponent(item.id)}`,
      report: reportItemHref(interview.id, item.id),
      practiceSimilar: practiceHref({
        topics: topicId ? [topicId] : [],
        difficulty: practiceDifficultyFor(difficulty),
        kinds: [item.kind],
        role: roleId,
      }),
    },
  };
}

/** One saved row as a view, or 404 (not the user's, or the item is no longer viewable). */
export function getSaved(userId: string, id: string): SavedItemView {
  const row = savedQuery(userId, eq(schema.savedItems.id, id)).get();
  if (!row) throw notFound("Saved question not found");
  return toView(row);
}

/** All of the user's saved questions (most recently saved first), filtered, with unfiltered facet counts. */
export function listSaved(userId: string, filters: SavedFilters = {}): SavedListResponse {
  const seen = new Set<string>();
  const all: SavedItemView[] = [];
  for (const row of savedQuery(userId).all()) {
    if (seen.has(row.item.id)) continue; // one per item even if a racing double-save slipped through
    seen.add(row.item.id);
    all.push(toView(row));
  }
  return { items: filterSaved(all, filters), total: all.length, facets: savedFacets(all) };
}

/** Which of these items the user has saved (own rows only; unknown / foreign ids are simply absent). */
export function savedStatus(userId: string, itemIds: string[]): Record<string, SavedMark> {
  if (!itemIds.length) return {};
  const rows = db
    .select({
      id: schema.savedItems.id,
      itemId: schema.savedItems.itemId,
      note: schema.savedItems.note,
      labels: schema.savedItems.labels,
    })
    .from(schema.savedItems)
    .where(and(eq(schema.savedItems.userId, userId), inArray(schema.savedItems.itemId, itemIds)))
    .orderBy(schema.savedItems.createdAt)
    .all();
  const out: Record<string, SavedMark> = {};
  for (const r of rows) out[r.itemId] ??= { id: r.id, note: r.note, labels: r.labels ?? [] };
  return out;
}

// ───────────────────────────── writes ─────────────────────────────

/**
 * Bookmark an item (idempotent per user + item: saving again returns the existing row, applying any note /
 * labels sent). The item must be in one of the user's interviews and closed.
 */
export function saveItem(userId: string, input: SaveItemRequest): SaveItemResponse {
  const row = db
    .select({
      itemId: schema.interviewItems.id,
      interviewId: schema.interviewItems.interviewId,
      itemStatus: schema.interviewItems.status,
      mode: schema.interviews.mode,
      interviewStatus: schema.interviews.status,
    })
    .from(schema.interviewItems)
    .innerJoin(schema.interviews, eq(schema.interviews.id, schema.interviewItems.interviewId))
    .where(and(eq(schema.interviewItems.id, input.itemId), eq(schema.interviews.userId, userId)))
    .get();
  if (!row || (input.interviewId && input.interviewId !== row.interviewId)) throw notFound("Question not found");
  if (row.itemStatus === "active") throw conflict("You can save this question once you've answered or skipped it.");
  if (row.interviewStatus === "active" && row.mode !== "practice") {
    throw conflict("You can save questions from this session once it's finished.");
  }

  const note = input.note === undefined ? undefined : normalizeNote(input.note);
  const labels = input.labels === undefined ? undefined : normalizeLabels(input.labels);
  const { id, created } = db.transaction((tx) => {
    const existing = tx
      .select({ id: schema.savedItems.id })
      .from(schema.savedItems)
      .where(and(eq(schema.savedItems.userId, userId), eq(schema.savedItems.itemId, row.itemId)))
      .get();
    if (existing) {
      if (note !== undefined || labels !== undefined) {
        tx.update(schema.savedItems)
          .set({ ...(note !== undefined && { note }), ...(labels !== undefined && { labels }), updatedAt: new Date().toISOString() })
          .where(eq(schema.savedItems.id, existing.id))
          .run();
      }
      return { id: existing.id, created: false };
    }
    const newRow = newId("sav_");
    tx.insert(schema.savedItems)
      .values({ id: newRow, userId, interviewId: row.interviewId, itemId: row.itemId, note: note ?? "", labels: labels ?? [] })
      .run();
    return { id: newRow, created: true };
  });
  return { saved: getSaved(userId, id), created };
}

/** Edit the note and / or labels of one of the user's saved questions. */
export function updateSaved(userId: string, id: string, patch: UpdateSavedRequest): SavedItemView {
  const res = db
    .update(schema.savedItems)
    .set({
      ...(patch.note !== undefined && { note: normalizeNote(patch.note) }),
      ...(patch.labels !== undefined && { labels: normalizeLabels(patch.labels) }),
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(schema.savedItems.id, id), eq(schema.savedItems.userId, userId)))
    .run();
  if (res.changes === 0) throw notFound("Saved question not found");
  return getSaved(userId, id);
}

export function deleteSaved(userId: string, id: string): void {
  const res = db
    .delete(schema.savedItems)
    .where(and(eq(schema.savedItems.id, id), eq(schema.savedItems.userId, userId)))
    .run();
  if (res.changes === 0) throw notFound("Saved question not found");
}

/** Most recent finished session with a report (the empty state links to it), or null. */
export function latestFinishedInterviewId(userId: string): string | null {
  const row = db
    .select({ id: schema.interviews.id })
    .from(schema.interviews)
    .innerJoin(schema.reports, eq(schema.reports.interviewId, schema.interviews.id))
    .where(and(eq(schema.interviews.userId, userId), ne(schema.interviews.status, "active")))
    .orderBy(desc(schema.interviews.startedAt))
    .limit(1)
    .get();
  return row?.id ?? null;
}
