import "server-only";
import { getProfile } from "@/server/queries";
import { targetBandFor } from "@/server/report/levels";
import { practiceHref } from "@/lib/prep";
import { ROLE_PRESETS, matchRolePreset, practiceTopic, rolePreset } from "@/lib/roles";
import type {
  DailyChallenge,
  HabitView,
  NextStep,
  ProgressView,
  ReadinessPoint,
  SkillPoint,
  TopicHeat,
  WeeklyRecap,
} from "@/lib/progress";
import { INTERVIEW_MODES, type InterviewMode, type RoleId } from "@/lib/types";
import { loadActivity, type ActivityItem, type ActivitySession } from "./activity";
import { computeChallenge } from "./challenge";
import { addDays, daysBetween, localDate, weekStart } from "./dates";
import { computeHabit } from "./habit";
import { topicHeat } from "./topics";

/**
 * Progress read model for /progress and the dashboard's daily challenge card. Everything is derived on read
 * from interviews / interview_items / reports — no tables of its own besides share links.
 */

export { userPrefs } from "./dates";

const WEEKS_OF_TIME = 8;

/** Engine ability (θ) → the 1..5 question level it handles about half the time (inverse of b = (d − 3)·0.9). */
function thetaToLevel(theta: number): number {
  return Math.round(Math.min(5, Math.max(1, theta / 0.9 + 3)) * 100) / 100;
}

function profileRole(userId: string): { roleId: RoleId; experienceLevel: ReturnType<typeof getProfile>["experienceLevel"] } {
  const p = getProfile(userId);
  return { roleId: p.roleId ?? matchRolePreset(p.targetRole), experienceLevel: p.experienceLevel };
}

/** A session counts once something was answered or a report exists (not a lobby that never began). */
const counted = (s: ActivitySession) => s.closed > 0 || s.report != null;

// ───────────────────────────── dashboard card ─────────────────────────────

export interface TodayView {
  challenge: DailyChallenge;
  habit: HabitView;
  roleLabel: string;
}

/** Today's challenge (for the profile's role) + streaks. */
export function getToday(userId: string, opts: { tz: string; weekGoal: number; roleId?: RoleId | null; now?: number }): TodayView {
  const me = profileRole(userId);
  const roleId = opts.roleId ?? me.roleId;
  const today = localDate(opts.now ?? Date.now(), opts.tz);
  const { items } = loadActivity(userId);
  return {
    challenge: computeChallenge({ userId, roleId, today, tz: opts.tz, items, experienceLevel: me.experienceLevel }),
    habit: computeHabit(items, { today, tz: opts.tz, weekGoal: opts.weekGoal }),
    roleLabel: rolePreset(roleId).label,
  };
}

// ───────────────────────────── progress page ─────────────────────────────

export function getProgress(
  userId: string,
  opts: { roleId?: RoleId | null; tz: string; weekGoal: number; now?: number },
): ProgressView {
  const { tz, weekGoal } = opts;
  const me = profileRole(userId);
  const profile = getProfile(userId);
  const roleId = opts.roleId ?? me.roleId;
  const today = localDate(opts.now ?? Date.now(), tz);
  const monday = weekStart(today);
  const { sessions, items } = loadActivity(userId);

  const roleSessions = sessions.filter((s) => s.roleId === roleId && counted(s));
  const roleItems = items.filter((i) => i.roleId === roleId);
  const bySession = new Map<string, number>();
  for (const s of sessions) if (counted(s)) bySession.set(s.roleId, (bySession.get(s.roleId) ?? 0) + 1);

  // skill level per session (sessions with answers only — the estimate is just the prior otherwise)
  const points: SkillPoint[] = roleSessions
    .filter((s) => s.closed > 0)
    .map((s) => ({
      id: s.id,
      date: s.startedAt,
      day: localDate(s.startedAt, tz),
      mode: s.mode,
      level: thetaToLevel(s.theta),
      questions: s.closed,
    }));
  const band = targetBandFor(profile.experienceLevel);
  const readiness: ReadinessPoint[] = roleSessions
    .filter((s) => s.report)
    .map((s) => ({
      id: s.id,
      date: s.startedAt,
      day: localDate(s.startedAt, tz),
      mode: s.mode,
      overall: s.report!.overall,
      readiness: s.report!.readiness,
    }));

  const modes = (Object.keys(INTERVIEW_MODES) as InterviewMode[]).map((mode) => {
    const list = roleSessions.filter((s) => s.mode === mode);
    const scored = list.filter((s) => s.report);
    return {
      mode,
      count: list.length,
      avgScore: scored.length ? Math.round(scored.reduce((a, s) => a + s.report!.overall, 0) / scored.length) : null,
    };
  });

  const weeklyTime = Array.from({ length: WEEKS_OF_TIME }, (_, i) => {
    const start = addDays(monday, -7 * (WEEKS_OF_TIME - 1 - i));
    const end = addDays(start, 7);
    const sec = roleSessions
      .filter((s) => {
        const d = localDate(s.startedAt, tz);
        return d >= start && d < end;
      })
      .reduce((a, s) => a + s.seconds, 0);
    return { weekStart: start, minutes: Math.round(sec / 60) };
  });

  const topics = topicHeat(userId, roleId, items);
  const habit = computeHabit(items, { today, tz, weekGoal });
  const challenge = computeChallenge({ userId, roleId, today, tz, items, experienceLevel: me.experienceLevel });
  const next = nextSteps({ roleId, topics, sessions: roleSessions, today, tz, challenge });

  return {
    roleId,
    roleLabel: rolePreset(roleId).label,
    roles: ROLE_PRESETS.map((p) => ({ id: p.id, label: p.label, sessions: bySession.get(p.id) ?? 0 })),
    today,
    totals: {
      sessions: roleSessions.length,
      questions: roleItems.filter((i) => i.submittedAt).length,
      solved: roleItems.filter((i) => i.solved).length,
      seconds: roleSessions.reduce((a, s) => a + s.seconds, 0),
      secondsThisWeek: roleSessions.filter((s) => localDate(s.startedAt, tz) >= monday).reduce((a, s) => a + s.seconds, 0),
    },
    skill: {
      points,
      band: { low: thetaToLevel(band.low), high: thetaToLevel(band.high), label: band.label },
      current: points.length ? points[points.length - 1].level : null,
      change: points.length >= 2 ? Math.round((points[points.length - 1].level - points[0].level) * 100) / 100 : null,
    },
    readiness,
    topics,
    modes,
    weeklyTime,
    habit,
    challenge,
    next,
    recap: weeklyRecap({ sessions, items, habit, today, tz, weekGoal, suggestion: next[0] ?? null }),
  };
}

// ───────────────────────────── what to do next ─────────────────────────────

function nextSteps(opts: {
  roleId: RoleId;
  topics: TopicHeat[];
  sessions: ActivitySession[];
  today: string;
  tz: string;
  challenge: DailyChallenge;
}): NextStep[] {
  const { roleId, topics, sessions, today, tz, challenge } = opts;
  const preset = rolePreset(roleId);
  if (sessions.length === 0) {
    return [
      {
        kind: "first",
        label: `Start your first ${preset.label} practice`,
        detail: "Untimed, with hints when you need them.",
        href: practiceHref({ role: roleId, difficulty: "adaptive" }),
      },
      {
        kind: "mock",
        label: "Or try a full technical interview",
        detail: "Two to three coding problems with a live interviewer.",
        href: `/interview/new?mode=technical&role=${roleId}`,
      },
    ];
  }

  const out: NextStep[] = [];
  const weakest = topics
    .filter((t) => t.attempts >= 2 && (t.status === "weak" || t.status === "developing") && t.topicId !== challenge.topicId)
    .sort((a, b) => (a.level ?? 0) - (b.level ?? 0))
    .slice(0, 2);
  for (const t of weakest) {
    out.push({
      kind: "topic",
      label: `Practice ${t.label}`,
      detail: `${t.solved} of ${t.attempts} solved${t.status === "weak" ? " — one of your weakest areas" : ""}.`,
      href: t.href,
    });
  }

  const untried = preset.practiceTopics
    .map((id) => topics.find((t) => t.topicId === id))
    .find((t): t is TopicHeat => t != null && t.attempts === 0 && t.topicId !== challenge.topicId);
  if (untried) {
    out.push({ kind: "new-topic", label: `Try ${untried.label}`, detail: "You haven't practiced this one yet.", href: untried.href });
  }

  const lastMock = [...sessions].reverse().find((s) => s.mode === "technical" || s.mode === "oa");
  const since = lastMock ? daysBetween(localDate(lastMock.startedAt, tz), today) : null;
  if (since == null || since >= 7) {
    out.push({
      kind: "mock",
      label: "Take a timed technical interview",
      detail: since == null ? "See how you do under interview conditions." : `Your last one was ${since} days ago.`,
      href: `/interview/new?mode=technical&role=${roleId}`,
    });
  }
  return out.slice(0, 4);
}

// ───────────────────────────── weekly recap ─────────────────────────────

function weeklyRecap(opts: {
  sessions: ActivitySession[];
  items: ActivityItem[];
  habit: HabitView;
  today: string;
  tz: string;
  weekGoal: number;
  suggestion: NextStep | null;
}): WeeklyRecap {
  const { today, tz } = opts;
  const from = addDays(today, -6);
  const inRange = (iso: string | null) => {
    if (!iso) return false;
    const d = localDate(iso, tz);
    return d >= from && d <= today;
  };
  const sessions = opts.sessions.filter((s) => counted(s) && inRange(s.startedAt));
  const answered = opts.items.filter((i) => inRange(i.submittedAt));
  const closed = opts.items.filter((i) => i.score != null && inRange(i.at));

  const tally = new Map<string, { solved: number; attempts: number; sum: number }>();
  for (const it of closed) {
    for (const id of it.topics) {
      const t = tally.get(id) ?? { solved: 0, attempts: 0, sum: 0 };
      t.attempts++;
      t.sum += it.score ?? 0;
      if (it.solved) t.solved++;
      tally.set(id, t);
    }
  }
  const known = [...tally.entries()].flatMap(([id, t]) => {
    const topic = practiceTopic(id);
    return topic ? [{ label: topic.label, solved: t.solved, attempts: t.attempts, acc: t.sum / t.attempts }] : [];
  });
  const strongest = known
    .filter((r) => r.acc >= 0.7)
    .sort((a, b) => b.solved - a.solved || b.acc - a.acc)
    .slice(0, 2)
    .map(({ label, solved, attempts }) => ({ label, solved, attempts }));
  const needsWork = known
    .filter((r) => r.acc < 0.6)
    .sort((a, b) => a.acc - b.acc || b.attempts - a.attempts)
    .slice(0, 2)
    .map(({ label, solved, attempts }) => ({ label, solved, attempts }));

  const scored = sessions.filter((s) => s.report);
  const best = scored.length ? scored.reduce((a, s) => (s.report!.overall > a.report!.overall ? s : a)) : null;

  return {
    from,
    to: today,
    sessions: sessions.length,
    questions: answered.length,
    solved: answered.filter((i) => i.solved).length,
    minutes: Math.round(sessions.reduce((a, s) => a + s.seconds, 0) / 60),
    activeDays: opts.habit.days.filter((d) => d.date >= from && d.date <= today && d.count > 0).length,
    goal: opts.weekGoal,
    best: best ? { id: best.id, mode: best.mode, overall: best.report!.overall } : null,
    strongest,
    needsWork,
    suggestion: opts.suggestion,
  };
}
