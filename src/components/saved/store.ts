"use client";
import * as React from "react";
import { api } from "@/lib/api";
import { SAVED_STATUS_MAX_IDS, type SavedItemView, type SavedMark, type SavedStatusResponse } from "@/lib/saved";

/**
 * Client-side "is this question saved?" cache shared by every bookmark button and note display on a page.
 * Lookups made in the same tick are batched into one GET /api/saved/status call, so a report with twelve
 * item cards costs one request. Every write in this module's consumers (save / edit / remove, on any page)
 * goes through `setMark`, so all of them stay in sync without refetching.
 */

/** itemId → mark; null = known not saved; missing = not loaded yet */
const marks = new Map<string, SavedMark | null>();
const listeners = new Set<() => void>();
const queued = new Set<string>();
const inflight = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMark(itemId: string): SavedMark | null | undefined {
  return marks.get(itemId);
}

export function setMark(itemId: string, mark: SavedMark | null) {
  marks.set(itemId, mark);
  emit();
}

export function markOf(view: Pick<SavedItemView, "id" | "note" | "labels">): SavedMark {
  return { id: view.id, note: view.note, labels: view.labels };
}

async function flush() {
  timer = null;
  const ids = [...queued];
  queued.clear();
  for (let i = 0; i < ids.length; i += SAVED_STATUS_MAX_IDS) {
    const chunk = ids.slice(i, i + SAVED_STATUS_MAX_IDS);
    for (const id of chunk) inflight.add(id);
    try {
      const res = await api<SavedStatusResponse>(`/api/saved/status?itemIds=${chunk.map(encodeURIComponent).join(",")}`);
      // a local save / removal that happened while this was in flight wins
      for (const id of chunk) if (!marks.has(id)) marks.set(id, res.saved[id] ?? null);
    } catch {
      /* leave unknown — buttons fall back to `initialSaved`; the next mount asks again */
    } finally {
      for (const id of chunk) inflight.delete(id);
    }
  }
  emit();
}

/** Ask for an item's saved state (batched). `force` re-asks even when it's already known. */
export function requestMark(itemId: string, force = false) {
  if (force) marks.delete(itemId);
  if (marks.has(itemId) || queued.has(itemId) || inflight.has(itemId)) return;
  queued.add(itemId);
  timer ??= setTimeout(() => void flush(), 0);
}

/** Saved state of one item: SavedMark, null (not saved) or undefined (still loading / unknown). */
export function useSavedMark(itemId: string): SavedMark | null | undefined {
  React.useEffect(() => requestMark(itemId), [itemId]);
  return React.useSyncExternalStore(
    subscribe,
    () => marks.get(itemId),
    () => undefined,
  );
}
