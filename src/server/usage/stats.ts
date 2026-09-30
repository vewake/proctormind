import "server-only";
import { count, eq, gte } from "drizzle-orm";
import { isRoleId, matchRolePreset } from "@/lib/roles";
import type { InterviewMode, RoleId } from "@/lib/types";
import { config } from "@/server/config";
import { db, schema } from "@/server/db";
import { DAY_MS, addDays, localDate } from "@/server/progress/dates";
import type { BudgetName } from "@/server/ratelimit";
import { getRunnerStatus } from "@/server/runner";
import { TTS_CHARS_PER_MIN } from "./index";
import { budgetUsage, ruleWindowUsage, usersAtBudgetCap, usersAtRuleCap } from "./limits";
import type { AdminBreakdownRow, AdminDay, AdminLimit, AdminPeriod, AdminStats } from "./types";

/**
 * Owner dashboard numbers: today's process-wide limits (in-memory, since the last restart) plus usage from the
 * database over the last 7 / 30 days. Aggregates only — no names or emails leave this module. Days are the
 * viewer's calendar days (`tz`); rows are read once for the last ~31 days and bucketed here.
 */

/** Completed sessions longer than this were left open (a forgotten tab) — kept out of the average length. */
const MAX_SESSION_MIN = 240;
const HISTORY_DAYS = 30;

function iso(ms: number | null): string | null {
  return ms == null ? null : new Date(ms).toISOString();
}

// ───────────────────────────── today's limits ─────────────────────────────

function budgetLimit(
  key: BudgetName,
  label: string,
  unit: string,
  now: number,
  approx?: { perUnit: number; unit: string },
): AdminLimit {
  const u = budgetUsage(key, "global", now);
  return {
    key,
    label,
    used: u.used,
    limit: u.limit,
    unit,
    approx: approx
      ? { used: Math.round(u.used / approx.perUnit), limit: Math.floor(u.limit / approx.perUnit), unit: approx.unit }
      : null,
    resetsAt: iso(u.resetsAt),
    atPersonalCap: usersAtBudgetCap(key, now),
  };
}

function limitsNow(now: number): AdminLimit[] {
  const sessions = ruleWindowUsage("interviewCreate", "global", "*", now);
  return [
    budgetLimit("genCoding", "Fresh coding problems", "problems", now),
    budgetLimit("genOther", "Other questions & feedback", "requests", now),
    budgetLimit("ttsChars", "Mira's voice", "characters", now, { perUnit: TTS_CHARS_PER_MIN, unit: "minutes" }),
    budgetLimit("sttSeconds", "Listening", "seconds of audio", now, { perUnit: 60, unit: "minutes" }),
    ...(sessions
      ? [
          {
            key: "sessions" as const,
            label: "New sessions",
            used: sessions.used,
            limit: sessions.limit,
            unit: "sessions",
            approx: null,
            resetsAt: iso(sessions.resetsAt),
            atPersonalCap: usersAtRuleCap("interviewCreate", now),
          },
        ]
      : []),
  ];
}

// ───────────────────────────── database ─────────────────────────────

interface SessionRow {
  day: string;
  mode: InterviewMode;
  roleId: RoleId;
  status: "active" | "completed" | "abandoned";
  minutes: number | null;
}

function readHistory(tz: string, now: number) {
  // a little more than 30 local days, whatever the zone; exact day filtering happens after bucketing
  const cutoff = new Date(now - (HISTORY_DAYS + 2) * DAY_MS).toISOString();
  const day = (at: string) => localDate(at, tz);

  const totalUsers = db.select({ n: count() }).from(schema.users).get()?.n ?? 0;
  const signups = db
    .select({ at: schema.users.createdAt })
    .from(schema.users)
    .where(gte(schema.users.createdAt, cutoff))
    .all()
    .map((r) => day(r.at));

  const sessions: SessionRow[] = db
    .select({
      createdAt: schema.interviews.createdAt,
      startedAt: schema.interviews.startedAt,
      endedAt: schema.interviews.endedAt,
      status: schema.interviews.status,
      mode: schema.interviews.mode,
      roleId: schema.interviews.roleId,
      targetRole: schema.interviews.targetRole,
    })
    .from(schema.interviews)
    .where(gte(schema.interviews.createdAt, cutoff))
    .all()
    .map((r) => {
      const minutes = r.endedAt ? (Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 60_000 : null;
      return {
        day: day(r.createdAt),
        mode: r.mode,
        roleId: isRoleId(r.roleId) ? r.roleId : matchRolePreset(r.targetRole),
        status: r.status,
        minutes: minutes != null && Number.isFinite(minutes) ? minutes : null,
      };
    });

  const reports = db
    .select({ at: schema.reports.createdAt })
    .from(schema.reports)
    .where(gte(schema.reports.createdAt, cutoff))
    .all()
    .map((r) => day(r.at));

  const shares = db
    .select({ at: schema.shareLinks.createdAt })
    .from(schema.shareLinks)
    .where(gte(schema.shareLinks.createdAt, cutoff))
    .all()
    .map((r) => day(r.at));

  const items = db
    .select({ at: schema.interviewItems.startedAt, mode: schema.interviews.mode })
    .from(schema.interviewItems)
    .innerJoin(schema.interviews, eq(schema.interviews.id, schema.interviewItems.interviewId))
    .where(gte(schema.interviewItems.startedAt, cutoff))
    .all()
    .map((r) => ({ day: day(r.at), practice: r.mode === "practice" }));

  return { totalUsers, signups, sessions, reports, shares, items };
}

type History = ReturnType<typeof readHistory>;

function breakdown<K extends string>(rows: SessionRow[], keyOf: (r: SessionRow) => K): AdminBreakdownRow<K>[] {
  const by = new Map<K, AdminBreakdownRow<K>>();
  for (const r of rows) {
    const key = keyOf(r);
    const b = by.get(key) ?? { key, started: 0, completed: 0 };
    b.started++;
    if (r.status === "completed") b.completed++;
    by.set(key, b);
  }
  return [...by.values()].sort((a, b) => b.started - a.started || b.completed - a.completed || a.key.localeCompare(b.key));
}

function periodOf(h: History, today: string, days: number): AdminPeriod {
  const from = addDays(today, -(days - 1));
  const inside = (d: string) => d >= from && d <= today;
  const sessions = h.sessions.filter((s) => inside(s.day));
  const lengths = sessions
    .filter((s) => s.status === "completed" && s.minutes != null && s.minutes > 0 && s.minutes <= MAX_SESSION_MIN)
    .map((s) => s.minutes as number);
  const items = h.items.filter((i) => inside(i.day));
  return {
    days,
    signups: h.signups.filter(inside).length,
    started: sessions.length,
    completed: sessions.filter((s) => s.status === "completed").length,
    endedEarly: sessions.filter((s) => s.status === "abandoned").length,
    reports: h.reports.filter(inside).length,
    practiceServed: items.filter((i) => i.practice).length,
    questionsServed: items.length,
    shares: h.shares.filter(inside).length,
    avgSessionMin: lengths.length ? Math.round((lengths.reduce((a, b) => a + b, 0) / lengths.length) * 10) / 10 : null,
    byMode: breakdown(sessions, (s) => s.mode),
    byRole: breakdown(sessions, (s) => s.roleId),
  };
}

function dailySeries(h: History, today: string): AdminDay[] {
  const days: AdminDay[] = [];
  const index = new Map<string, AdminDay>();
  for (let i = HISTORY_DAYS - 1; i >= 0; i--) {
    const d: AdminDay = { date: addDays(today, -i), started: 0, completed: 0, signups: 0 };
    days.push(d);
    index.set(d.date, d);
  }
  for (const s of h.sessions) {
    const d = index.get(s.day);
    if (!d) continue;
    d.started++;
    if (s.status === "completed") d.completed++;
  }
  for (const at of h.signups) {
    const d = index.get(at);
    if (d) d.signups++;
  }
  return days;
}

// ───────────────────────────── entry point ─────────────────────────────

/** Process start (the in-memory limits count from here), fixed once so refreshes show the same time. */
const SERVER_SINCE = new Date(Math.round((Date.now() - process.uptime() * 1000) / 1000) * 1000).toISOString();

export async function getAdminStats(tz: string): Promise<AdminStats> {
  const now = Date.now();
  const today = localDate(now, tz);
  const history = readHistory(tz, now);
  const runner = await getRunnerStatus().catch(() => null);
  return {
    at: new Date(now).toISOString(),
    tz,
    serverSince: SERVER_SINCE,
    system: {
      llm: config.llm.enabled,
      model: config.llm.enabled ? config.llm.model : null,
      voice: config.deepgram.enabled,
      runner: runner?.mode ?? "unavailable",
      runnerDetail: runner?.reason ?? "couldn't check the code runner",
    },
    limits: limitsNow(now),
    users: { total: history.totalUsers, today: history.signups.filter((d) => d === today).length },
    periods: { d7: periodOf(history, today, 7), d30: periodOf(history, today, 30) },
    days: dailySeries(history, today),
  };
}
