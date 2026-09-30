/**
 * Saved questions & notes — client-safe view types, limits and the filter logic shared by the API
 * (src/server/saved) and the /saved page. A saved question is a bookmark on one CLOSED interview item
 * (submitted or skipped) with the user's own note and labels; it never carries answers or hidden tests.
 */
import type { Difficulty, InterviewMode, ItemKind, RoleId } from "./types";

export const SAVED_NOTE_MAX = 2000;
export const SAVED_LABELS_MAX = 8;
export const SAVED_LABEL_MAX_LEN = 24;
/** most item ids per GET /api/saved/status call */
export const SAVED_STATUS_MAX_IDS = 100;
/** offered in the label pickers before the user has labels of their own */
export const SUGGESTED_LABELS = ["revisit", "tricky", "key pattern", "must know"] as const;

export type SavedResultTone = "success" | "warning" | "danger" | "neutral";

export interface SavedItemView {
  /** saved row id (PATCH / DELETE /api/saved/:id) */
  id: string;
  itemId: string;
  interviewId: string;
  title: string;
  kind: ItemKind;
  difficulty: Difficulty;
  /** best-matching practice topic (src/lib/roles.ts PRACTICE_TOPICS), null when nothing fits */
  topicId: string | null;
  topicLabel: string | null;
  mode: InterviewMode;
  roleId: RoleId;
  /** when the question was answered or skipped */
  answeredAt: string;
  savedAt: string;
  updatedAt: string;
  status: "submitted" | "skipped";
  /** 0..100, null when skipped / not scored */
  score: number | null;
  /** plain-language result, e.g. "Solved", "Partly", "Not yet", "Skipped" */
  result: { label: string; tone: SavedResultTone };
  note: string;
  labels: string[];
  links: {
    /** /review/:itemId — only for closed items (always, for anything listed) */
    review: string | null;
    /** /report/:interviewId#item-:itemId */
    report: string;
    /** practice deep link: /interview/new?mode=practice&kinds=…&topics=…&difficulty=…&role=… */
    practiceSimilar: string;
  };
}

/** What a bookmark button / note display needs to know about one item. */
export interface SavedMark {
  id: string;
  note: string;
  labels: string[];
}

export interface SavedFilters {
  kind?: ItemKind | null;
  /** practice topic id */
  topic?: string | null;
  label?: string | null;
  /** case-insensitive text search over the title, note and labels */
  q?: string | null;
}

export interface SavedFacets {
  kinds: { kind: ItemKind; count: number }[];
  topics: { id: string; label: string; count: number }[];
  labels: { label: string; count: number }[];
}

/** GET /api/saved?kind=&topic=&label=&q= */
export interface SavedListResponse {
  /** matching items, most recently saved first */
  items: SavedItemView[];
  /** all saved items, before filtering */
  total: number;
  /** counts over all saved items (filter chips) */
  facets: SavedFacets;
}

/** POST /api/saved → { saved, created } (201 when created, 200 when it was already saved) */
export interface SaveItemRequest {
  itemId: string;
  /** optional cross-check: the item must belong to this interview */
  interviewId?: string;
  note?: string;
  labels?: string[];
}
export interface SaveItemResponse {
  saved: SavedItemView;
  created: boolean;
}

/** PATCH /api/saved/:id → { saved } */
export interface UpdateSavedRequest {
  note?: string;
  labels?: string[];
}

/** GET /api/saved/status?itemIds=a,b → saved items among them (absent = not saved) */
export interface SavedStatusResponse {
  saved: Record<string, SavedMark>;
}

// ───────────────────────────── helpers (client + server) ─────────────────────────────

/** Trim, collapse inner whitespace, drop empties and case-insensitive duplicates (first spelling wins). */
export function normalizeLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of labels) {
    const label = raw.replace(/\s+/g, " ").trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/** CRLF → LF and no trailing whitespace; the note keeps the user's own line breaks. */
export function normalizeNote(note: string): string {
  return note.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
}

export function hasActiveFilters(f: SavedFilters): boolean {
  return Boolean(f.kind || f.topic || f.label || f.q?.trim());
}

/** The one filter implementation — used by GET /api/saved and by the /saved page for instant filtering. */
export function filterSaved(items: SavedItemView[], f: SavedFilters): SavedItemView[] {
  const q = f.q?.trim().toLowerCase() ?? "";
  const label = f.label?.trim().toLowerCase() ?? "";
  return items.filter((it) => {
    if (f.kind && it.kind !== f.kind) return false;
    if (f.topic && it.topicId !== f.topic) return false;
    if (label && !it.labels.some((l) => l.toLowerCase() === label)) return false;
    if (q) {
      const hay = `${it.title}\n${it.note}\n${it.labels.join(" ")}\n${it.topicLabel ?? ""}`.toLowerCase();
      if (!q.split(/\s+/).every((word) => hay.includes(word))) return false;
    }
    return true;
  });
}

const KIND_ORDER: ItemKind[] = ["coding", "mcq", "conceptual"];

export function savedFacets(items: SavedItemView[]): SavedFacets {
  const kinds = new Map<ItemKind, number>();
  const topics = new Map<string, { label: string; count: number }>();
  const labels = new Map<string, { label: string; count: number }>();
  for (const it of items) {
    kinds.set(it.kind, (kinds.get(it.kind) ?? 0) + 1);
    if (it.topicId && it.topicLabel) {
      const t = topics.get(it.topicId) ?? { label: it.topicLabel, count: 0 };
      t.count++;
      topics.set(it.topicId, t);
    }
    for (const l of it.labels) {
      const key = l.toLowerCase();
      const e = labels.get(key) ?? { label: l, count: 0 };
      e.count++;
      labels.set(key, e);
    }
  }
  return {
    kinds: KIND_ORDER.filter((k) => kinds.has(k)).map((kind) => ({ kind, count: kinds.get(kind)! })),
    topics: [...topics.entries()]
      .map(([id, t]) => ({ id, label: t.label, count: t.count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    labels: [...labels.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  };
}

/** Anchor of an item card on the report page (the report's ItemCard carries id="item-<itemId>"). */
export function reportItemHref(interviewId: string, itemId: string): string {
  return `/report/${encodeURIComponent(interviewId)}#item-${encodeURIComponent(itemId)}`;
}
