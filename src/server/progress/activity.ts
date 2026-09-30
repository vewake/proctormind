import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { topicsForItem } from "@/server/prep/mastery";
import { SOLVED_AT } from "@/server/engine/practice";
import { matchRolePreset } from "@/lib/roles";
import type { Difficulty, InterviewMode, InterviewStatus, ItemKind, ItemStatus, Readiness, RoleId } from "@/lib/types";

/**
 * Everything the progress module derives its numbers from, read in one pass: the user's sessions (with the
 * headline numbers of their reports) and every question they were served, mapped to practice topics.
 * Read-only — nothing is written on submit.
 */

/** score at/above which a question counts as solved — the engine's rule (a solution seen first caps the score below it) */
export { SOLVED_AT };
/** a session left open for hours shouldn't count as hours of practice */
const MAX_SESSION_SEC = 4 * 3600;

export interface ActivitySession {
  id: string;
  mode: InterviewMode;
  status: InterviewStatus;
  roleId: RoleId;
  startedAt: string;
  endedAt: string | null;
  /** final ability estimate (engine scale) */
  theta: number;
  /** questions answered (submitted) */
  answered: number;
  /** questions submitted or skipped (evidence for the ability estimate) */
  closed: number;
  seconds: number;
  report: { overall: number; readiness: Readiness } | null;
}

export interface ActivityItem {
  id: string;
  interviewId: string;
  roleId: RoleId;
  kind: ItemKind;
  difficulty: Difficulty;
  status: ItemStatus;
  /** 0..1; skipped = 0; null while active */
  score: number | null;
  /** submitted with score ≥ SOLVED_AT (a solution revealed before a correct submit caps the score below it) */
  solved: boolean;
  submittedAt: string | null;
  /** when it was closed (submit time; skipped → when it was served); null while active */
  at: string | null;
  /** practice topic ids (src/lib/roles.ts) */
  topics: string[];
}

export interface Activity {
  sessions: ActivitySession[];
  items: ActivityItem[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function ms(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** Sessions oldest first, items in answer order. */
export function loadActivity(userId: string): Activity {
  const rows = db.select().from(schema.interviews).where(eq(schema.interviews.userId, userId)).all();
  if (rows.length === 0) return { sessions: [], items: [] };
  const ids = rows.map((r) => r.id);

  const reports = new Map(
    db
      .select()
      .from(schema.reports)
      .where(inArray(schema.reports.interviewId, ids))
      .all()
      .map((r) => [r.interviewId, r.data]),
  );

  // practice topic each slot was generated for (engine selection log)
  const logged = new Map<string, string>();
  for (const iv of rows) {
    const engine = isRecord(iv.engineState) ? iv.engineState.engine : null;
    const selections = isRecord(engine) && Array.isArray(engine.selections) ? engine.selections : [];
    for (const s of selections) {
      if (isRecord(s) && typeof s.seq === "number" && typeof s.topic === "string" && s.topic) logged.set(`${iv.id}:${s.seq}`, s.topic);
    }
  }

  const itemRows = db
    .select({
      id: schema.interviewItems.id,
      interviewId: schema.interviewItems.interviewId,
      seq: schema.interviewItems.seq,
      kind: schema.interviewItems.kind,
      difficulty: schema.interviewItems.difficulty,
      status: schema.interviewItems.status,
      score: schema.interviewItems.score,
      content: schema.interviewItems.content,
      startedAt: schema.interviewItems.startedAt,
      submittedAt: schema.interviewItems.submittedAt,
    })
    .from(schema.interviewItems)
    .where(inArray(schema.interviewItems.interviewId, ids))
    .all();

  const roleOf = new Map<string, RoleId>(rows.map((r) => [r.id, r.roleId ?? matchRolePreset(r.targetRole)]));
  const items: ActivityItem[] = itemRows.map((r) => {
    const score = r.status === "skipped" ? 0 : r.status === "active" ? null : r.score;
    return {
      id: r.id,
      interviewId: r.interviewId,
      roleId: roleOf.get(r.interviewId) ?? "swe",
      kind: r.kind,
      difficulty: Math.min(5, Math.max(1, Math.round(r.difficulty))) as Difficulty,
      status: r.status,
      score,
      solved: r.status === "submitted" && (score ?? 0) >= SOLVED_AT,
      submittedAt: r.status === "submitted" ? (r.submittedAt ?? r.startedAt) : null,
      at: r.status === "active" ? null : (r.submittedAt ?? r.startedAt),
      topics: topicsForItem({
        kind: r.kind,
        topics: r.content.topics ?? [],
        category: r.content.kind === "mcq" ? r.content.category : null,
        loggedTopic: logged.get(`${r.interviewId}:${r.seq}`) ?? null,
      }),
    };
  });
  items.sort((a, b) => (a.at ?? "~").localeCompare(b.at ?? "~"));

  const byInterview = new Map<string, typeof itemRows>();
  for (const r of itemRows) {
    const list = byInterview.get(r.interviewId) ?? [];
    list.push(r);
    byInterview.set(r.interviewId, list);
  }

  const sessions: ActivitySession[] = rows
    .map((r) => {
      const its = byInterview.get(r.id) ?? [];
      const report = reports.get(r.id) ?? null;
      return {
        id: r.id,
        mode: r.mode,
        status: r.status,
        roleId: roleOf.get(r.id) ?? "swe",
        startedAt: r.startedAt,
        endedAt: r.endedAt,
        theta: r.theta,
        answered: its.filter((i) => i.status === "submitted").length,
        closed: its.filter((i) => i.status !== "active").length,
        seconds: sessionSeconds(r, its, report),
        report: report ? { overall: report.overall, readiness: report.readiness } : null,
      };
    })
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  return { sessions, items };
}

/** Practice time of one session: the report's active time when there is one, else first start → last answer. */
function sessionSeconds(
  row: typeof schema.interviews.$inferSelect,
  items: { startedAt: string; submittedAt: string | null }[],
  report: { durationSec: number; practice?: { activeSec: number } } | null,
): number {
  const fromReport = report?.practice?.activeSec ?? report?.durationSec;
  if (typeof fromReport === "number" && Number.isFinite(fromReport) && fromReport > 0) {
    return Math.min(MAX_SESSION_SEC, Math.round(fromReport));
  }
  const engine = isRecord(row.engineState) ? row.engineState.engine : null;
  const begun = isRecord(engine) && typeof engine.begunAt === "string" ? engine.begunAt : null;
  const start = ms(begun) ?? ms(row.startedAt);
  const ends = [ms(row.endedAt), ...items.map((i) => ms(i.submittedAt))].filter((t): t is number => t != null);
  if (start == null || ends.length === 0) return 0;
  return Math.min(MAX_SESSION_SEC, Math.max(0, Math.round((Math.max(...ends) - start) / 1000)));
}
