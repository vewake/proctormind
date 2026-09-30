import "server-only";
import { desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { Interview } from "@/server/db/schema";
import { SOLVED_AT, finalizeStaleSessions } from "@/server/engine";
import { readEngineState } from "@/server/engine/state";
import { getProfile } from "@/server/queries";
import { PRACTICE_TOPICS, matchRolePreset, practiceTopic } from "@/lib/roles";
import type {
  ExperienceLevel,
  InterviewMode,
  InterviewReport,
  InterviewStatus,
  Language,
  PracticeDifficulty,
  Readiness,
  RoleId,
} from "@/lib/types";

/** Belt and braces after finalizeStaleSessions: a timed session this far past its clock is never offered as "Resume". */
const RESUME_GRACE_MS = 2 * 60_000;

export interface DashboardSession {
  id: string;
  mode: InterviewMode;
  status: InterviewStatus;
  targetRole: string;
  roleId: RoleId;
  startedAt: string;
  endedAt: string | null;
  durationSec: number;
  itemCount: number;
  overall: number | null;
  understanding: number | null;
  readiness: Readiness | null;
  /** practice sessions: level and how it went (null for mock interviews) */
  practice: { difficulty: PracticeDifficulty; answered: number; solved: number } | null;
  /** a timed session whose clock ran out while it was still open (not resumable) */
  timedOut: boolean;
}

export interface DashboardActive {
  id: string;
  mode: InterviewMode;
  targetRole: string;
  startedAt: string;
  answered: number;
  /** planned questions; 0 for open-ended practice */
  total: number;
  timed: boolean;
}

export interface DashboardNextUp {
  interviewId: string;
  mode: InterviewMode;
  startedAt: string;
  /** coaching lines from that session's report, most important first */
  recommendations: string[];
  /** one-click follow-ups (practice deep links) */
  nextSteps: { label: string; href: string }[];
}

export interface DashboardData {
  profile: {
    targetRole: string;
    roleId: RoleId;
    experienceLevel: ExperienceLevel;
    preferredLanguage: Language;
    headline: string | null;
    topSkills: string[];
    focusAreas: string[];
    hasResume: boolean;
  };
  /** sessions that can still be resumed, newest first */
  active: DashboardActive[];
  /** finished (or timed-out) sessions, newest first */
  sessions: DashboardSession[];
  stats: {
    completed: number;
    /** mean overall score of scored mock interviews (practice is excluded — it has no pass/fail) */
    avgScore: number | null;
    bestUnderstanding: number | null;
    practiceSec: number;
    /** mean of the last three scored mock interviews minus the three before them (null with < 2 scored) */
    trendDelta: number | null;
    practiceAnswered: number;
    practiceSolved: number;
  };
  /** oldest → newest, scored mock interviews */
  trend: { id: string; startedAt: string; overall: number; understanding: number }[];
  weakTopics: { topic: string; accuracy: number; attempts: number; sessions: number }[];
  /** practice topic ids to suggest first (weakest first); empty until there is history */
  weakPracticeTopics: string[];
  nextUp: DashboardNextUp | null;
}

function secondsBetween(a: string, b: string | null): number {
  if (!b) return 0;
  const d = (new Date(b).getTime() - new Date(a).getTime()) / 1000;
  return Number.isFinite(d) ? Math.max(0, Math.round(d)) : 0;
}

/**
 * When a timed session's clock runs out (epoch ms), or null when it isn't running: untimed practice, or a
 * session nobody has begun yet (the clock starts at "Begin").
 */
function clockEnd(i: Interview, answered: number): number | null {
  if (i.durationMin <= 0) return null;
  const begunAt = readEngineState(i).begunAt;
  const start = begunAt ?? (answered > 0 ? i.startedAt : null);
  if (!start) return null;
  const t = Date.parse(start);
  return Number.isFinite(t) ? t + i.durationMin * 60_000 : null;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** A report topic (tag or practice topic id) → the practice topic that covers it. */
function toPracticeTopic(topic: string): string | null {
  const key = topic.trim().toLowerCase();
  if (practiceTopic(key)) return key;
  const hit = PRACTICE_TOPICS.find((p) => (p.tags as string[]).includes(key));
  return hit?.id ?? null;
}

export function getDashboardData(userId: string): DashboardData {
  // expired timed sessions are completed (or abandoned) first, so they never show up as "Resume"
  finalizeStaleSessions(userId);
  const profileRow = getProfile(userId);
  const interviews = db
    .select()
    .from(schema.interviews)
    .where(eq(schema.interviews.userId, userId))
    .orderBy(desc(schema.interviews.startedAt))
    .all();
  const ids = interviews.map((i) => i.id);
  const reports = ids.length
    ? db.select().from(schema.reports).where(inArray(schema.reports.interviewId, ids)).all()
    : [];
  const reportById = new Map<string, InterviewReport>(reports.map((r) => [r.interviewId, r.data]));
  // statuses only: they're stored ahead of the (large) question / evaluation blobs, so this read stays cheap
  // however long the history; scores are read just for practice sessions that have no report yet
  const items = ids.length
    ? db
        .select({ interviewId: schema.interviewItems.interviewId, status: schema.interviewItems.status })
        .from(schema.interviewItems)
        .where(inArray(schema.interviewItems.interviewId, ids))
        .all()
    : [];
  const itemsBy = new Map<string, typeof items>();
  for (const it of items) {
    const list = itemsBy.get(it.interviewId) ?? [];
    list.push(it);
    itemsBy.set(it.interviewId, list);
  }
  const submitted = (id: string) => (itemsBy.get(id) ?? []).some((x) => x.status === "submitted");
  const unreported = interviews.filter((i) => i.mode === "practice" && !reportById.has(i.id)).map((i) => i.id);
  const solvedBy = new Map<string, number>();
  if (unreported.length) {
    const scored = db
      .select({ interviewId: schema.interviewItems.interviewId, status: schema.interviewItems.status, score: schema.interviewItems.score })
      .from(schema.interviewItems)
      .where(inArray(schema.interviewItems.interviewId, unreported))
      .all();
    // the engine's rule (PracticeStats): a solution seen before a correct submit already caps the score
    for (const x of scored) {
      if (x.status === "submitted" && (x.score ?? 0) >= SOLVED_AT) solvedBy.set(x.interviewId, (solvedBy.get(x.interviewId) ?? 0) + 1);
    }
  }

  const now = Date.now();
  const active: DashboardActive[] = [];
  const sessions: DashboardSession[] = [];

  for (const i of interviews) {
    const its = itemsBy.get(i.id) ?? [];
    const answered = its.filter((x) => x.status !== "active").length;
    const end = i.status === "active" ? clockEnd(i, answered) : null;
    const timedOut = end != null && now > end + RESUME_GRACE_MS;

    if (i.status === "active" && !timedOut) {
      active.push({
        id: i.id,
        mode: i.mode,
        targetRole: i.targetRole,
        startedAt: i.startedAt,
        answered,
        total: i.mode === "practice" ? 0 : i.plan.length,
        timed: i.durationMin > 0,
      });
      continue;
    }

    const r = reportById.get(i.id);
    const practice =
      i.mode === "practice"
        ? {
            difficulty: i.settings?.difficulty ?? "adaptive",
            answered: r?.practice?.attempted ?? answered,
            solved: r?.practice?.solved ?? solvedBy.get(i.id) ?? 0,
          }
        : null;
    sessions.push({
      id: i.id,
      mode: i.mode,
      status: i.status,
      targetRole: i.targetRole,
      roleId: i.roleId ?? matchRolePreset(i.targetRole),
      startedAt: i.startedAt,
      endedAt: i.endedAt,
      // without a report, wall-clock time can include hours away from an abandoned session: cap it at the clock
      durationSec:
        r?.practice?.activeSec ??
        r?.durationSec ??
        (i.durationMin > 0
          ? Math.min(i.durationMin * 60, timedOut ? i.durationMin * 60 : secondsBetween(i.startedAt, i.endedAt))
          : secondsBetween(i.startedAt, i.endedAt)),
      itemCount: its.length,
      overall: r && i.mode !== "practice" ? r.overall : null,
      understanding: r && i.mode !== "practice" ? r.understanding.score : null,
      readiness: r && i.mode !== "practice" ? r.readiness : null,
      practice,
      timedOut,
    });
  }

  const scored = sessions.filter((s) => s.overall != null);
  const completed = sessions.filter((s) => s.status === "completed").length;
  const avgScore = scored.length ? Math.round(mean(scored.map((s) => s.overall ?? 0))) : null;
  const bestUnderstanding = scored.length ? Math.max(...scored.map((s) => s.understanding ?? 0)) : null;
  const practiceSec = sessions.reduce((a, s) => a + s.durationSec, 0);
  const recent = scored.slice(0, 3).map((s) => s.overall ?? 0);
  const before = scored.slice(3, 6).map((s) => s.overall ?? 0);
  const trendDelta =
    scored.length >= 2
      ? before.length
        ? Math.round(mean(recent) - mean(before))
        : Math.round((scored[0].overall ?? 0) - (scored[scored.length - 1].overall ?? 0))
      : null;
  const practiceRows = sessions.filter((s) => s.practice);
  const practiceAnswered = practiceRows.reduce((a, s) => a + (s.practice?.answered ?? 0), 0);
  const practiceSolved = practiceRows.reduce((a, s) => a + (s.practice?.solved ?? 0), 0);

  const trend = scored
    .slice(0, 12)
    .reverse()
    .map((s) => ({ id: s.id, startedAt: s.startedAt, overall: s.overall ?? 0, understanding: s.understanding ?? 0 }));

  // Topic accuracy across all reports (mock topics + practice per-topic results), weighted by attempts.
  const topicAgg = new Map<string, { sum: number; attempts: number; sessions: number }>();
  const addTopic = (topic: string, accuracy: number, attempts: number) => {
    if (attempts <= 0) return;
    const cur = topicAgg.get(topic) ?? { sum: 0, attempts: 0, sessions: 0 };
    cur.sum += accuracy * attempts;
    cur.attempts += attempts;
    cur.sessions += 1;
    topicAgg.set(topic, cur);
  };
  for (const r of reportById.values()) {
    for (const t of r.topics ?? []) addTopic(t.topic, t.accuracy, t.attempts);
    for (const t of r.practice?.byTopic ?? []) addTopic(t.topic, (t.solved / Math.max(1, t.attempted)) * 100, t.attempted);
  }
  const weakTopics = [...topicAgg.entries()]
    .map(([topic, v]) => ({
      topic,
      accuracy: Math.round(v.sum / Math.max(1, v.attempts)),
      attempts: v.attempts,
      sessions: v.sessions,
    }))
    .filter((t) => t.accuracy < 75)
    .sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts)
    .slice(0, 5);
  const weakPracticeTopics = [
    ...new Set(weakTopics.map((t) => toPracticeTopic(t.topic)).filter((t): t is string => t != null)),
  ].slice(0, 3);

  // "Next up" comes from the newest reported session with at least one answered question (a session that was
  // ended with everything skipped has nothing to coach on)
  const latest = sessions.find((s) => reportById.has(s.id) && submitted(s.id));
  const latestReport = latest ? reportById.get(latest.id) : undefined;
  const fallbackStep =
    weakPracticeTopics.length > 0
      ? [
          {
            label: "Practice your weak spots",
            href: `/interview/new?mode=practice&topics=${weakPracticeTopics.slice(0, 2).join(",")}`,
          },
        ]
      : [];
  const nextUp: DashboardNextUp | null =
    latest && latestReport
      ? {
          interviewId: latest.id,
          mode: latest.mode,
          startedAt: latest.startedAt,
          recommendations: (latestReport.recommendations ?? []).filter(Boolean).slice(0, 3),
          nextSteps: (latestReport.practice?.nextSteps?.length ? latestReport.practice.nextSteps : fallbackStep).slice(0, 2),
        }
      : null;

  const resume = profileRow.resume;
  const topSkills = resume
    ? [...resume.skills]
        .sort((a, b) => b.confidence - a.confidence)
        .map((s) => s.name)
        .filter((n, i, arr) => arr.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i)
        .slice(0, 8)
    : [];

  return {
    profile: {
      targetRole: profileRow.targetRole,
      roleId: profileRow.roleId ?? matchRolePreset(profileRow.targetRole),
      experienceLevel: profileRow.experienceLevel,
      preferredLanguage: profileRow.preferredLanguage,
      headline: resume?.headline ?? null,
      topSkills,
      focusAreas: profileRow.focusAreas ?? [],
      hasResume: Boolean(resume),
    },
    active,
    sessions,
    stats: { completed, avgScore, bestUnderstanding, practiceSec, trendDelta, practiceAnswered, practiceSolved },
    trend,
    weakTopics,
    weakPracticeTopics,
    nextUp,
  };
}
