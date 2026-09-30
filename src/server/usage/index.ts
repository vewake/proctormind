import "server-only";
import { getCapabilities } from "@/server/capabilities";
import { BUDGETS, budgetLeft, type BudgetName } from "@/server/ratelimit";
import { budgetUsage, ruleWindowUsage, type WindowUsage } from "./limits";
import type { UsageKind, UsageRow, UsageView } from "./types";

export type { UsageKind, UsageRow, UsageView } from "./types";

/**
 * "What you have left today": the daily allowances that matter to one person, in plain units. Read from the
 * in-memory limits (src/server/ratelimit.ts) — they reset when the server restarts, so the copy says "today"
 * and "about", never exact accounting. Rows that don't apply on this server are left out (no voice rows
 * without cloud voice, no fresh-question rows without the model).
 */

/** Spoken characters per minute of Mira's voice (~150 words a minute). */
export const TTS_CHARS_PER_MIN = 900;

const COPY: Record<UsageKind, Pick<UsageRow, "label" | "noun" | "after">> = {
  coding: {
    label: "Fresh coding problems",
    noun: "fresh coding problems",
    after: "you'll get problems from our hand-picked set",
  },
  questions: {
    label: "Other questions & feedback",
    noun: "fresh questions and feedback",
    after: "you'll get hand-picked questions and shorter feedback",
  },
  speaking: {
    label: "Mira's voice",
    noun: "minutes of Mira's voice",
    after: "Mira talks with your browser's built-in voice",
  },
  listening: {
    label: "Listening",
    noun: "minutes of listening",
    after: "your browser's own speech recognition listens instead, where it's available",
  },
  sessions: {
    label: "New sessions",
    noun: "new sessions",
    after: "you can still finish a session that's already open",
  },
};

/** The window that decides when more becomes available: the process-wide one when it is the tighter limit. */
function resetOf(mine: WindowUsage, all: WindowUsage): number | null {
  const globalTighter = all.limit - all.used < mine.limit - mine.used;
  return (globalTighter ? all.resetsAt : null) ?? mine.resetsAt;
}

function iso(ms: number | null): string | null {
  return ms == null ? null : new Date(ms).toISOString();
}

function budgetRow(kind: UsageKind, name: BudgetName, userId: string, now: number, perUnit = 1): UsageRow {
  const mine = budgetUsage(name, { userId }, now);
  const all = budgetUsage(name, "global", now);
  return {
    kind,
    ...COPY[kind],
    left: Math.floor(budgetLeft(name, userId) / perUnit),
    limit: Math.floor(BUDGETS[name].user / perUnit),
    approx: perUnit !== 1,
    resetsAt: iso(resetOf(mine, all)),
  };
}

function sessionsRow(userId: string, now: number): UsageRow | null {
  const mine = ruleWindowUsage("interviewCreate", "user", userId, now);
  if (!mine) return null;
  const all = ruleWindowUsage("interviewCreate", "global", "*", now) ?? mine;
  const left = Math.max(0, Math.min(mine.limit - mine.used, all.limit - all.used));
  return { kind: "sessions", ...COPY.sessions, left, limit: mine.limit, approx: false, resetsAt: iso(resetOf(mine, all)) };
}

export async function getUsage(userId: string): Promise<UsageView> {
  const caps = await getCapabilities();
  const now = Date.now();
  const rows: UsageRow[] = [];
  // fresh coding problems are verified by running them, so they need the model and the code runner
  if (caps.llm && caps.runner !== "unavailable") rows.push(budgetRow("coding", "genCoding", userId, now));
  if (caps.llm) rows.push(budgetRow("questions", "genOther", userId, now));
  if (caps.deepgram) {
    rows.push(budgetRow("speaking", "ttsChars", userId, now, TTS_CHARS_PER_MIN));
    rows.push(budgetRow("listening", "sttSeconds", userId, now, 60));
  }
  const sessions = sessionsRow(userId, now);
  if (sessions) rows.push(sessions);
  return { rows, at: new Date(now).toISOString() };
}
