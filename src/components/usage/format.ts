import type { UsageRow } from "@/server/usage/types";

/**
 * Copy for the usage meter. Every time phrase is relative to the server's `at` (not the browser clock), so the
 * server render and the client render say the same thing.
 */

export type UsageTone = "ok" | "low" | "out";

/** "low" at a fifth or less of the allowance left. */
export function usageTone(row: UsageRow): UsageTone {
  if (row.left <= 0 || row.limit <= 0) return "out";
  return row.left / row.limit <= 0.2 ? "low" : "ok";
}

/** Share of the allowance still available, 0..1. */
export function leftShare(row: UsageRow): number {
  return row.limit > 0 ? Math.min(1, Math.max(0, row.left / row.limit)) : 0;
}

/** "resets in about 6 hours" — null when nothing has been used yet (no window running). */
export function resetPhrase(resetsAt: string | null, now: string): string | null {
  if (!resetsAt) return null;
  const ms = Date.parse(resetsAt) - Date.parse(now);
  if (!Number.isFinite(ms)) return null;
  if (ms <= 90_000) return "resets in a minute or two";
  const min = Math.round(ms / 60_000);
  if (min < 10) return `resets in about ${min} minutes`;
  if (min < 55) return `resets in about ${Math.round(min / 5) * 5} minutes`;
  if (min < 90) return "resets in about an hour";
  const h = Math.round(ms / 3_600_000);
  return `resets in about ${h} hours`;
}

/** "7 of 25 fresh coding problems left today" / "About 80 of 88 minutes of Mira's voice left today". */
export function leftSentence(row: UsageRow): string {
  if (row.left <= 0) return `No ${row.noun} left today`;
  const of = `${row.left} of ${row.limit} ${row.noun} left today`;
  return row.approx ? `About ${of}` : of;
}

/** Compact value for a meter row: "7 of 25", "about 80 of 88 min", "Used up". */
export function leftValue(row: UsageRow): string {
  if (row.left <= 0) return "Used up";
  const unit = row.kind === "speaking" || row.kind === "listening" ? " min" : "";
  return `${row.approx ? "about " : ""}${row.left} of ${row.limit}${unit}`;
}

/** "Until it resets, you'll get problems from our hand-picked set." */
export function afterSentence(row: UsageRow): string {
  return `Until it resets, ${row.after}.`;
}

export function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
