import "server-only";
import { conflict } from "../http";

/**
 * Per-user store for tasks generated in Labs (SQL problems, debug variants, review tasks, notebooks).
 *
 * In-memory on purpose: Labs has no table of its own yet (see the integration notes — once these formats
 * join interviews they live in interview_items / generated_items like everything else). The newest
 * MAX_PER_USER per format are kept for STORE_TTL_MS; a restart forgets them and the page offers the curated
 * set plus "Generate" again. Kept on globalThis so every route bundle shares one store.
 */

export type StoredFormat = "sql" | "debug" | "review" | "notebook";

interface Entry {
  userId: string;
  format: StoredFormat;
  createdAt: number;
  item: unknown;
}

const MAX_PER_USER = 12;
const STORE_TTL_MS = 24 * 60 * 60 * 1000;

interface StoreGlobals {
  items: Map<string, Entry>;
  inflight: Set<string>;
}

const g = globalThis as typeof globalThis & { __pmFormatStore?: StoreGlobals };

function state(): StoreGlobals {
  g.__pmFormatStore ??= { items: new Map(), inflight: new Set() };
  return g.__pmFormatStore;
}

function sweep(s: StoreGlobals, now: number): void {
  for (const [id, e] of s.items) if (now - e.createdAt > STORE_TTL_MS) s.items.delete(id);
}

export function putGenerated<T extends { id: string }>(userId: string, format: StoredFormat, item: T): void {
  const s = state();
  const now = Date.now();
  sweep(s, now);
  s.items.set(item.id, { userId, format, createdAt: now, item });
  const mine = [...s.items.entries()]
    .filter(([, e]) => e.userId === userId && e.format === format)
    .sort((a, b) => b[1].createdAt - a[1].createdAt);
  for (const [id] of mine.slice(MAX_PER_USER)) s.items.delete(id);
}

export function getGenerated<T>(userId: string, format: StoredFormat, id: string): T | null {
  const e = state().items.get(id);
  if (!e || e.userId !== userId || e.format !== format) return null;
  if (Date.now() - e.createdAt > STORE_TTL_MS) return null;
  return e.item as T;
}

/** The user's generated items of one format, newest first. */
export function listGenerated<T>(userId: string, format: StoredFormat): T[] {
  const s = state();
  sweep(s, Date.now());
  return [...s.items.values()]
    .filter((e) => e.userId === userId && e.format === format)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((e) => e.item as T);
}

/** One generation per user and format at a time: a second click while one is running gets a 409. */
export async function singleFlight<T>(userId: string, format: StoredFormat, fn: () => Promise<T>): Promise<T> {
  const s = state();
  const key = `${userId}:${format}`;
  if (s.inflight.has(key)) throw conflict("A new one is already being prepared. It'll be ready in a moment.");
  s.inflight.add(key);
  try {
    return await fn();
  } finally {
    s.inflight.delete(key);
  }
}
