import "server-only";
import { and, count, desc, eq } from "drizzle-orm";
import { newId } from "../auth";
import { db, schema } from "../db";
import type { Language } from "@/lib/types";

/*
 * Editor snapshots for session replay. The draft autosave (and optionally the interviewer turn, which carries
 * the current code) call `recordCodeSnapshot` after they have validated ownership. Throttled per item:
 *   - identical to the last stored snapshot → skipped
 *   - at most one row per MIN_GAP_MS; a change inside the window is kept as "pending" and written when the
 *     window ends (trailing write), so the last edit of a burst isn't lost
 *   - at most MAX_PER_ITEM rows per item; code over MAX_CODE_CHARS is ignored
 * Never throws: replay is a nice-to-have and must not break saving a draft.
 */

const MIN_GAP_MS = 10_000;
const MAX_PER_ITEM = 300;
const MAX_CODE_CHARS = 100_000;
/** forget idle per-item state after this long (it is reloaded from the DB on the next call) */
const IDLE_MS = 15 * 60_000;

interface ItemState {
  lastAt: number;
  lastCode: string | null;
  stored: number;
  pending: { language: Language; code: string } | null;
  timer: ReturnType<typeof setTimeout> | null;
  touchedAt: number;
}

const g = globalThis as typeof globalThis & { __pmSnapshots?: Map<string, ItemState> };
const states = (g.__pmSnapshots ??= new Map<string, ItemState>());

function sweep(now: number): void {
  if (states.size < 200) return;
  for (const [k, s] of states) if (!s.timer && now - s.touchedAt > IDLE_MS) states.delete(k);
}

function loadState(interviewId: string, itemId: string, now: number): ItemState {
  const last = db
    .select({ code: schema.codeSnapshots.code, createdAt: schema.codeSnapshots.createdAt })
    .from(schema.codeSnapshots)
    .where(and(eq(schema.codeSnapshots.interviewId, interviewId), eq(schema.codeSnapshots.itemId, itemId)))
    .orderBy(desc(schema.codeSnapshots.createdAt))
    .limit(1)
    .get();
  const stored =
    db
      .select({ n: count() })
      .from(schema.codeSnapshots)
      .where(and(eq(schema.codeSnapshots.interviewId, interviewId), eq(schema.codeSnapshots.itemId, itemId)))
      .get()?.n ?? 0;
  return {
    lastAt: last ? Date.parse(last.createdAt) : 0,
    lastCode: last?.code ?? null,
    stored,
    pending: null,
    timer: null,
    touchedAt: now,
  };
}

/** Insert one snapshot if the item is still an active coding item of that interview. */
function write(interviewId: string, itemId: string, s: ItemState, language: Language, code: string): void {
  const item = db
    .select({ kind: schema.interviewItems.kind, status: schema.interviewItems.status })
    .from(schema.interviewItems)
    .where(and(eq(schema.interviewItems.id, itemId), eq(schema.interviewItems.interviewId, interviewId)))
    .get();
  if (!item || item.kind !== "coding" || item.status !== "active") return;
  db.insert(schema.codeSnapshots).values({ id: newId("snap_"), interviewId, itemId, language, code }).run();
  s.lastAt = Date.now();
  s.lastCode = code;
  s.stored++;
}

/**
 * Record the editor contents of a coding item for replay (throttled; see the header). Call it after the
 * caller has checked the interview belongs to the signed-in user.
 */
export function recordCodeSnapshot(interviewId: string, itemId: string, language: Language, code: string): void {
  try {
    if (!interviewId || !itemId || code.length > MAX_CODE_CHARS) return;
    const key = `${interviewId}:${itemId}`;
    const now = Date.now();
    sweep(now);
    let s = states.get(key);
    if (!s) {
      s = loadState(interviewId, itemId, now);
      states.set(key, s);
    }
    s.touchedAt = now;
    if (s.stored >= MAX_PER_ITEM) return;
    if (code === s.lastCode) {
      // back to what is already stored: nothing to flush
      s.pending = null;
      return;
    }
    const wait = s.lastAt + MIN_GAP_MS - now;
    if (wait <= 0) {
      s.pending = null;
      write(interviewId, itemId, s, language, code);
      return;
    }
    s.pending = { language, code };
    if (s.timer) return;
    const state = s;
    state.timer = setTimeout(() => {
      state.timer = null;
      const p = state.pending;
      state.pending = null;
      if (!p || p.code === state.lastCode || state.stored >= MAX_PER_ITEM) return;
      try {
        write(interviewId, itemId, state, p.language, p.code);
      } catch (err) {
        console.warn("[replay] snapshot write failed:", err);
      }
    }, wait);
    state.timer.unref?.();
  } catch (err) {
    console.warn("[replay] snapshot skipped:", err);
  }
}
