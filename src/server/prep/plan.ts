import "server-only";
import { and, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { badRequest } from "@/server/http";
import { getProfile } from "@/server/queries";
import { chatJSON, llmEnabled } from "@/server/llm";
import { difficultyToB } from "@/server/engine/irt";
import { TAGS } from "@/lib/tags";
import { PRACTICE_TOPICS, ROLE_IDS, isRoleId, matchRolePreset, practiceTopic, rolePreset } from "@/lib/roles";
import {
  COMPETENCIES,
  READY_AT,
  practiceHref,
  type PlanDay,
  type PlanTask,
  type PrepPlanInput,
  type PrepPlanRecord,
  type PrepPlanView,
  type ReadinessForecast,
  type ReviewCard,
  type TopicMastery,
} from "@/lib/prep";
import { INTERVIEW_MODES, type Difficulty, type InterviewMode, type RoleId } from "@/lib/types";
import type { PrepPlanRow } from "@/server/db/schema";
import { defaultTargetLevel, getMastery, loadAnsweredItems, topicsForItem, type AnsweredItem } from "./mastery";
import {
  DAY_MS,
  addDays,
  aiBudget,
  clamp,
  clip,
  dayLabel,
  daysBetween,
  localDate,
  prettyDate,
  sigmoid,
  spendAi,
  weekday,
} from "./util";

/**
 * Goal-based prep plans: the user gives a role (+ optional job description), an interview date and a weekly
 * time budget; we turn topic mastery into a day-by-day schedule (practice blocks on the weakest focus topics,
 * due reviews, a weekly mock, weekly behavioral work, an onsite rehearsal before the date) and a readiness
 * forecast. The schedule is recomputed on every read, so it adapts as mastery changes; ticks are stored by
 * stable task id (date + kind).
 */

const OPEN_ENDED_DAYS = 28;
/** θ gained per focused practice hour on a topic (keeps the forecast honest rather than rosy) */
const THETA_PER_HOUR = 0.3;
/** readiness is judged on this many focus topics (the plan's top priorities) */
const FORECAST_TOPICS = 6;
/** share of the weekly budget that goes into topic practice (the rest: mocks, reviews, stories) */
const PRACTICE_SHARE = 0.7;

// ───────────────────────────── persistence ─────────────────────────────

function toRecord(row: PrepPlanRow): PrepPlanRecord {
  return {
    roleId: row.roleId,
    targetRole: row.targetRole,
    interviewDate: row.interviewDate ?? null,
    hoursPerWeek: row.hoursPerWeek,
    jobDescription: row.jobDescription ?? null,
    jdSkills: row.jdSkills ?? [],
    focusTopics: row.focusTopics ?? [],
    targetLevel: row.targetLevel,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getPlanRow(userId: string): PrepPlanRow | null {
  return db.select().from(schema.prepPlans).where(eq(schema.prepPlans.userId, userId)).get() ?? null;
}

export function getPlan(userId: string): PrepPlanRecord | null {
  const row = getPlanRow(userId);
  return row ? toRecord(row) : null;
}

export function deletePlan(userId: string): void {
  db.delete(schema.prepPlans).where(eq(schema.prepPlans.userId, userId)).run();
}

/** Tick / untick a task by hand. */
export function setTaskDone(userId: string, taskId: string, done: boolean): void {
  const row = getPlanRow(userId);
  if (!row) return;
  const next = { ...row.done };
  if (done) next[taskId] = new Date().toISOString();
  else delete next[taskId];
  // keep the map small: drop ticks older than ~3 months
  const cutoff = new Date(Date.now() - 90 * DAY_MS).toISOString().slice(0, 10);
  for (const k of Object.keys(next)) if (k.slice(0, 10) < cutoff) delete next[k];
  db.update(schema.prepPlans).set({ done: next }).where(eq(schema.prepPlans.userId, userId)).run();
}

// ───────────────────────────── job description ─────────────────────────────

interface JdReading {
  roleId: RoleId | null;
  skills: string[];
  topics: string[];
  seniority: "junior" | "mid" | "senior" | "unknown";
}

const TOPIC_IDS = PRACTICE_TOPICS.map((t) => t.id) as [string, ...string[]];

const JdSchema = z.object({
  roleId: z.enum(ROLE_IDS as [RoleId, ...RoleId[]]),
  seniority: z.enum(["junior", "mid", "senior", "unknown"]),
  skills: z.array(z.string()).max(14),
  topics: z.array(z.enum(TOPIC_IDS)).max(8),
});

function wordHit(text: string, phrase: string): boolean {
  const p = phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${p}(?:$|[^a-z0-9])`).test(text);
}

function readJdHeuristic(jd: string): JdReading {
  const text = jd.toLowerCase();
  const scored = PRACTICE_TOPICS.map((t) => {
    let score = 0;
    for (const w of [t.label, ...t.tags, ...(t.concepts ?? [])]) if (wordHit(text, w.replace(/-/g, " ")) || wordHit(text, w)) score++;
    return { id: t.id, score };
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  const skills = TAGS.filter((tag) => tag.length > 2 && wordHit(text, tag.replace(/-/g, " "))).slice(0, 12);
  const seniority = /\b(senior|staff|principal|lead)\b/.test(text)
    ? "senior"
    : /\b(junior|entry[- ]level|graduate|new grad|intern)\b/.test(text)
      ? "junior"
      : /\b[3-5]\+? years\b/.test(text)
        ? "mid"
        : "unknown";
  return { roleId: matchRolePreset(jd.slice(0, 400)), skills, topics: scored.slice(0, 6).map((s) => s.id), seniority };
}

async function readJd(userId: string, jd: string): Promise<JdReading> {
  if (!llmEnabled() || !aiBudget(userId)) return readJdHeuristic(jd);
  try {
    const out = await chatJSON({
      name: "job_description",
      effort: "minimal",
      maxTokens: 700,
      schema: JdSchema,
      system:
        "You read software job descriptions for an interview-prep app. Pick the closest role preset, the seniority, up to 12 concrete skills they ask for (short names), and the practice topics (ids from the allowed list) an interview for this job will most likely test, most important first. Output JSON only.",
      prompt: `Role presets: ${ROLE_IDS.join(", ")}\nPractice topic ids: ${PRACTICE_TOPICS.map((t) => `${t.id} (${t.label})`).join("; ")}\n\nJob description:\n"""${clip(jd, 6000)}"""`,
    });
    return { roleId: out.roleId, skills: out.skills.map((s) => clip(s, 40)).filter(Boolean), topics: out.topics, seniority: out.seniority };
  } catch (err) {
    console.warn(`[prep] job description reading failed: ${err instanceof Error ? err.message : String(err)}`);
    return readJdHeuristic(jd);
  }
}

// ───────────────────────────── save ─────────────────────────────

export const PlanInputSchema = z.object({
  roleId: z.enum(ROLE_IDS as [RoleId, ...RoleId[]]),
  targetRole: z.string().trim().max(120).optional(),
  interviewDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  hoursPerWeek: z.number().int().min(1).max(40),
  jobDescription: z.string().trim().max(20_000).optional(),
});

/** YYYY-MM-DD naming a real day ("2027-02-30" and "2026-13-01" roll over in Date.UTC — not accepted). */
function isCalendarDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

export async function savePlan(userId: string, input: PrepPlanInput, tz: string): Promise<PrepPlanRecord> {
  const profile = getProfile(userId);
  const today = localDate(Date.now(), tz);
  if (input.interviewDate) {
    if (!isCalendarDate(input.interviewDate)) throw badRequest("That date doesn't exist — pick a real interview date.");
    const ahead = daysBetween(today, input.interviewDate);
    if (!Number.isFinite(ahead) || ahead < 0) throw badRequest("Pick an interview date from today onwards.");
    if (ahead > 366) throw badRequest("Pick an interview date within the next year.");
  }
  const prev = getPlanRow(userId);
  const jd = input.jobDescription?.trim() || null;

  let jdSkills: string[] = [];
  let jdTopics: string[] = [];
  let seniority: JdReading["seniority"] = "unknown";
  if (jd) {
    if (prev?.jobDescription === jd) {
      jdSkills = prev.jdSkills;
      jdTopics = prev.focusTopics;
    } else {
      spendAi(userId, "jd", { burst: 4, everyMs: 30_000 });
      const reading = await readJd(userId, jd);
      jdSkills = reading.skills;
      jdTopics = reading.topics;
      seniority = reading.seniority;
    }
  }
  const preset = rolePreset(input.roleId);
  // the role's topics the job description stresses, then the rest of the role's, then up to two JD-only extras
  const roleTopics = new Set<string>(preset.practiceTopics);
  const focus = [
    ...new Set([
      ...jdTopics.filter((t) => roleTopics.has(t)),
      ...preset.practiceTopics,
      ...jdTopics.filter((t) => !roleTopics.has(t)).slice(0, 2),
    ]),
  ]
    .filter((id) => practiceTopic(id))
    .slice(0, 8);
  const targetLevel: Difficulty =
    seniority === "senior" ? 4 : seniority === "junior" ? 3 : (prev?.targetLevel ?? defaultTargetLevel(profile.experienceLevel));
  const values = {
    roleId: input.roleId,
    targetRole: clip(input.targetRole || (isRoleId(profile.roleId) && profile.roleId === input.roleId ? profile.targetRole : preset.label), 120),
    interviewDate: input.interviewDate,
    hoursPerWeek: input.hoursPerWeek,
    jobDescription: jd,
    jdSkills,
    focusTopics: focus,
    targetLevel,
    updatedAt: new Date().toISOString(),
  };
  if (prev) db.update(schema.prepPlans).set(values).where(eq(schema.prepPlans.userId, userId)).run();
  else db.insert(schema.prepPlans).values({ userId, ...values }).run();
  return toRecord(getPlanRow(userId)!);
}

// ───────────────────────────── forecast ─────────────────────────────

function focusTopics(topics: TopicMastery[], order: string[]): TopicMastery[] {
  const f = topics.filter((t) => t.focus).sort((a, b) => rank(order, a.topicId) - rank(order, b.topicId));
  return (f.length ? f : topics).slice(0, FORECAST_TOPICS);
}

function rank(order: string[], id: string): number {
  const i = order.indexOf(id);
  return i < 0 ? order.length : i;
}

/** Simulated readiness (0..1) after `weeks` at `hoursPerWeek`, practice spread over the gaps. */
function simulate(topics: TopicMastery[], targetLevel: Difficulty, hoursPerWeek: number, weeks: number): number {
  if (!topics.length) return 0;
  const b = difficultyToB(targetLevel);
  const theta = topics.map((t) => {
    const l = clamp(t.level, 0.01, 0.99);
    return b + Math.log(l / (1 - l)) / 1.2;
  });
  let remaining = weeks;
  while (remaining > 0) {
    const step = Math.min(1, remaining);
    const levels = theta.map((th) => sigmoid(1.2 * (th - b)));
    const gaps = levels.map((l) => Math.max(0.02, 0.95 - l));
    const total = gaps.reduce((s, g) => s + g, 0);
    const hours = hoursPerWeek * PRACTICE_SHARE * step;
    for (let i = 0; i < theta.length; i++) theta[i] += THETA_PER_HOUR * hours * (gaps[i] / total);
    remaining -= step;
  }
  return theta.reduce((s, th) => s + sigmoid(1.2 * (th - b)), 0) / theta.length;
}

function forecastFor(
  topics: TopicMastery[],
  plan: PrepPlanRecord,
  today: string,
  daysLeft: number | null,
): ReadinessForecast {
  const focus = focusTopics(topics, plan.focusTopics);
  const early = focus.filter((t) => t.attempts === 0).length * 2 >= focus.length;
  const nowR = focus.length ? focus.reduce((s, t) => s + t.level, 0) / focus.length : 0;
  const ready = READY_AT / 100;
  let readyBy: string | null = null;
  if (nowR >= ready) readyBy = today;
  else {
    for (let d = 7; d <= 182; d += 7) {
      if (simulate(focus, plan.targetLevel, plan.hoursPerWeek, d / 7) >= ready) {
        readyBy = addDays(today, d);
        break;
      }
    }
  }
  const atDate = daysLeft != null && daysLeft >= 0 ? simulate(focus, plan.targetLevel, plan.hoursPerWeek, daysLeft / 7) : null;
  let hoursNeeded: number | null = null;
  if (atDate != null && atDate < ready && daysLeft != null && daysLeft > 0) {
    for (let h = plan.hoursPerWeek + 1; h <= 30; h++) {
      if (simulate(focus, plan.targetLevel, h, daysLeft / 7) >= ready) {
        hoursNeeded = h;
        break;
      }
    }
  }
  const onTrack = atDate != null ? atDate >= ready : readyBy != null && daysBetween(today, readyBy) <= OPEN_ENDED_DAYS;
  const levelWord = plan.targetLevel >= 4 ? "hard" : plan.targetLevel <= 2 ? "easy" : "medium";
  let note: string;
  if (nowR >= ready) note = `You're already solid on ${levelWord}-level questions in your focus topics — keep the streak and sharpen with mocks.`;
  else if (daysLeft != null && daysLeft < 0) note = "Your interview date has passed — set a new date to get a fresh plan.";
  else if (atDate != null && onTrack && readyBy)
    note = `At ${plan.hoursPerWeek} h a week you should be ready around ${prettyDate(readyBy)}${daysLeft ? ` — ${Math.max(0, daysBetween(readyBy, plan.interviewDate!))} days to spare` : ""}.`;
  else if (atDate != null && hoursNeeded) note = `To be ready by ${prettyDate(plan.interviewDate!)}, aim for about ${hoursNeeded} h a week — or give yourself a little more time.`;
  else if (atDate != null) note = `That's a tight timeline — focus on your weakest topics first and consider moving the date if you can.`;
  else if (readyBy) note = `At ${plan.hoursPerWeek} h a week you should be ready around ${prettyDate(readyBy)}.`;
  else note = "Keep practising — the estimate sharpens as you answer more questions.";
  if (early && nowR < ready) note = `Early estimate — you haven't practised most focus topics yet. ${note}`;
  return {
    now: Math.round(nowR * 100),
    atDate: atDate == null ? null : Math.round(atDate * 100),
    readyBy,
    onTrack,
    hoursNeeded,
    note,
  };
}

// ───────────────────────────── schedule ─────────────────────────────

/** Study weekdays (0 = Sun) for a weekly budget. */
function studyDays(hoursPerWeek: number): number[] {
  if (hoursPerWeek <= 3) return [1, 3, 6];
  if (hoursPerWeek <= 5) return [1, 2, 4, 6];
  if (hoursPerWeek <= 8) return [1, 2, 3, 4, 6];
  return [1, 2, 3, 4, 5, 6];
}

function mockMode(roleId: RoleId): InterviewMode {
  return roleId === "devops" || roleId === "data-scientist" ? "oa" : "technical";
}

interface Activity {
  /** local date → practice topic ids answered that day (with counts) */
  topicsByDay: Map<string, Map<string, number>>;
  /** local date → interview modes completed that day */
  modesByDay: Map<string, Set<InterviewMode>>;
  storyDays: Set<string>;
  reviewDays: Map<string, number>;
  onsiteDays: Set<string>;
  activeDays: Set<string>;
  minutesByDay: Map<string, number>;
}

/** `items`: the user's answered items (already loaded for mastery — the item scan is the expensive read). */
function loadActivity(userId: string, tz: string, sinceIso: string, items: AnsweredItem[]): Activity {
  const a: Activity = {
    topicsByDay: new Map(),
    modesByDay: new Map(),
    storyDays: new Set(),
    reviewDays: new Map(),
    onsiteDays: new Set(),
    activeDays: new Set(),
    minutesByDay: new Map(),
  };
  for (const it of items) {
    if (it.at < sinceIso || it.status === "active") continue;
    const d = localDate(it.at, tz);
    a.activeDays.add(d);
    const m = a.topicsByDay.get(d) ?? new Map<string, number>();
    for (const t of topicsForItem(it)) m.set(t, (m.get(t) ?? 0) + 1);
    a.topicsByDay.set(d, m);
  }
  for (const t of items) {
    if (t.startedAt < sinceIso || !t.submittedAt) continue;
    const min = clamp((Date.parse(t.submittedAt) - Date.parse(t.startedAt)) / 60_000, 0, 40);
    const d = localDate(t.submittedAt, tz);
    a.minutesByDay.set(d, (a.minutesByDay.get(d) ?? 0) + min);
  }
  // a mock counts once it's completed (not when it's created, nor when it was abandoned)
  const interviews = db
    .select({ mode: schema.interviews.mode, startedAt: schema.interviews.startedAt, endedAt: schema.interviews.endedAt })
    .from(schema.interviews)
    .where(
      and(eq(schema.interviews.userId, userId), eq(schema.interviews.status, "completed"), gte(schema.interviews.startedAt, sinceIso)),
    )
    .all();
  for (const iv of interviews) {
    const d = localDate(iv.endedAt ?? iv.startedAt, tz);
    const s = a.modesByDay.get(d) ?? new Set<InterviewMode>();
    s.add(iv.mode);
    a.modesByDay.set(d, s);
  }
  const stories = db
    .select({ updatedAt: schema.stories.updatedAt })
    .from(schema.stories)
    .where(and(eq(schema.stories.userId, userId), gte(schema.stories.updatedAt, sinceIso)))
    .all();
  for (const s of stories) {
    const d = localDate(s.updatedAt, tz);
    a.storyDays.add(d);
    a.activeDays.add(d);
  }
  const marks = db
    .select({ createdAt: schema.reviewMarks.createdAt })
    .from(schema.reviewMarks)
    .where(and(eq(schema.reviewMarks.userId, userId), gte(schema.reviewMarks.createdAt, sinceIso)))
    .all();
  for (const m of marks) {
    const d = localDate(m.createdAt, tz);
    a.reviewDays.set(d, (a.reviewDays.get(d) ?? 0) + 1);
    a.activeDays.add(d);
  }
  // the onsite rehearsal is done when a loop is finished (debriefed), not when one is created
  const loops = db
    .select({ completedAt: schema.onsiteLoops.completedAt })
    .from(schema.onsiteLoops)
    .where(and(eq(schema.onsiteLoops.userId, userId), eq(schema.onsiteLoops.status, "completed")))
    .all();
  for (const l of loops) {
    if (l.completedAt && l.completedAt >= sinceIso) a.onsiteDays.add(localDate(l.completedAt, tz));
  }
  return a;
}

function storyGap(userId: string): { count: number; gap: string | null } {
  const rows = db.select({ competencies: schema.stories.competencies }).from(schema.stories).where(eq(schema.stories.userId, userId)).all();
  const covered = new Set(rows.flatMap((r) => r.competencies));
  const gap = COMPETENCIES.find((c) => !covered.has(c.id));
  return { count: rows.length, gap: gap?.label ?? null };
}

interface ScheduleCtx {
  plan: PrepPlanRecord;
  today: string;
  topics: TopicMastery[];
  due: ReviewCard[];
  dueByDate: Map<string, number>;
  activity: Activity;
  done: Record<string, string>;
  stories: { count: number; gap: string | null };
  onsiteDate: string | null;
}

function daysUntilNextStudy(date: string, days: number[]): string {
  let d = date;
  for (let i = 0; i < 7 && !days.includes(weekday(d)); i++) d = addDays(d, -1);
  return d;
}

function buildDay(ctx: ScheduleCtx, date: string, studyIndex: number): PlanDay {
  const { plan, today } = ctx;
  const study = studyDays(plan.hoursPerWeek);
  const isInterviewDay = plan.interviewDate === date;
  const isStudyDay = study.includes(weekday(date));
  const dayBefore = plan.interviewDate != null && addDays(date, 1) === plan.interviewDate;
  const tasks: PlanTask[] = [];
  const act = ctx.activity;
  const mk = (kind: PlanTask["kind"], slot: string, t: Omit<PlanTask, "id" | "date" | "kind" | "done" | "auto">, autoDone: boolean): PlanTask => {
    const id = `${date}:${slot}`;
    const manual = Boolean(ctx.done[id]);
    return { id, date, kind, ...t, done: manual || autoDone, auto: autoDone && !manual };
  };

  if (isInterviewDay) {
    tasks.push(
      mk("rest", "rest", { title: "Interview day", detail: "Skim your stories, warm up with one easy question, and get there early. You've prepared for this.", minutes: 0, href: "/stories", topics: [] }, false),
    );
    return finishDay(date, today, tasks, true);
  }

  // due reviews (today: the real queue; later days: cards that fall due then)
  const dueCount = (date === today ? ctx.due.length : 0) + (ctx.dueByDate.get(date) ?? 0);
  if (dueCount > 0) {
    const reviewed = act.reviewDays.get(date) ?? 0;
    tasks.push(
      mk(
        "review",
        "review",
        {
          title: `Review ${dueCount} missed question${dueCount === 1 ? "" : "s"}`,
          detail: "Re-read the key idea and retry — spaced out so it sticks.",
          minutes: Math.min(25, 6 * dueCount),
          href: date === today && ctx.due[0] ? `/review/${ctx.due[0].itemId}` : date === today ? "/plan#review" : null,
          topics: [],
        },
        reviewed >= Math.min(3, dueCount) || (date === today && reviewed > 0 && ctx.due.length === 0),
      ),
    );
  }

  if (dayBefore) {
    tasks.push(
      mk("stories", "stories", { title: "Rehearse your stories", detail: "Say your top three STAR stories out loud once. Keep it light — rest matters today.", minutes: 20, href: "/stories", topics: [] }, act.storyDays.has(date)),
    );
    return finishDay(date, today, tasks, false);
  }
  if (!isStudyDay) return finishDay(date, today, tasks, false);

  const budget = Math.round((plan.hoursPerWeek * 60) / study.length / 5) * 5;
  let left = budget - tasks.reduce((s, t) => s + t.minutes, 0);

  if (ctx.onsiteDate === date) {
    tasks.push(
      mk(
        "onsite",
        "onsite",
        { title: "Full onsite rehearsal", detail: "Back-to-back rounds with a combined debrief — the closest thing to the real day.", minutes: 150, href: "/onsite", topics: [] },
        act.onsiteDays.has(date),
      ),
    );
    return finishDay(date, today, tasks, false);
  }

  const lastStudyDayOfWeek = study[study.length - 1] === weekday(date);
  const firstStudyDayOfWeek = study[0] === weekday(date);
  if (lastStudyDayOfWeek) {
    const mode = mockMode(plan.roleId);
    const modes = act.modesByDay.get(date);
    tasks.push(
      mk(
        "mock",
        "mock",
        {
          title: `Mock ${INTERVIEW_MODES[mode].label.toLowerCase()}`,
          detail: "Timed, with follow-up questions — check how the week's practice holds up under pressure.",
          minutes: INTERVIEW_MODES[mode].defaultDurationMin,
          href: `/interview/new?mode=${mode}&role=${plan.roleId}`,
          topics: [],
        },
        Boolean(modes && [...modes].some((m) => m !== "practice")),
      ),
    );
    left -= INTERVIEW_MODES[mode].defaultDurationMin;
  } else if (firstStudyDayOfWeek) {
    const s = ctx.stories;
    tasks.push(
      mk(
        "behavioral",
        "behavioral",
        s.count < 4
          ? {
              title: s.gap ? `Write a STAR story: ${s.gap.toLowerCase()}` : "Write a STAR story",
              detail: "Behavioral rounds reuse the same 5–6 stories. Draft one from your resume and tighten the result.",
              minutes: 20,
              href: "/stories",
              topics: [],
            }
          : {
              title: "Tell a story out loud",
              detail: "Answer one behavioral question out loud — keep it under two minutes, with a measurable result.",
              minutes: 20,
              href: "/stories",
              topics: [],
            },
        act.storyDays.has(date),
      ),
    );
    left -= 20;
  }

  if (left >= 15) {
    const ranked = [...ctx.topics.filter((t) => t.focus)].sort((a, b) => a.level - b.level);
    const pool = ranked.length ? ranked : ctx.topics.slice(0, 4);
    if (pool.length) {
      const rot = pool.slice(0, Math.min(4, pool.length));
      const main = rot[studyIndex % rot.length];
      // every third study day, stretch into something that isn't the weakest (breadth + confidence)
      const stretch = studyIndex % 3 === 2 && pool.length > 4 ? pool[4 + (Math.floor(studyIndex / 3) % (pool.length - 4))] : null;
      const pick = stretch ?? main;
      const second = left >= 60 && rot.length > 1 ? rot[(studyIndex + 1) % rot.length] : null;
      const topicIds = second && second.topicId !== pick.topicId ? [pick.topicId, second.topicId] : [pick.topicId];
      const done = topicIds.some((id) => (act.topicsByDay.get(date)?.get(id) ?? 0) >= 3);
      const t = practiceTopic(pick.topicId);
      const statusWord = pick.attempts === 0 ? "New" : pick.status === "weak" ? "Weak spot" : pick.status === "strong" ? "Keep sharp" : "Building";
      const href = new URL(pick.practiceHref, "http://x");
      href.searchParams.set("topics", topicIds.join(","));
      tasks.push(
        mk(
          "practice",
          "practice",
          {
            title: `Practice: ${topicIds.map((id) => practiceTopic(id)?.label ?? id).join(" + ")}`,
            detail: `${statusWord}${t ? ` · ${t.group}` : ""} · untimed, with hints when you need them.`,
            minutes: Math.max(15, left),
            href: `${href.pathname}?${href.searchParams.toString().replace(/%2C/g, ",")}`,
            topics: topicIds,
          },
          done,
        ),
      );
    } else {
      tasks.push(
        mk(
          "practice",
          "practice",
          {
            title: "Practice session",
            detail: "Adaptive difficulty across your role's topics.",
            minutes: Math.max(15, left),
            href: practiceHref({ difficulty: "adaptive", role: plan.roleId }),
            topics: [],
          },
          (act.topicsByDay.get(date)?.size ?? 0) > 0,
        ),
      );
    }
  }
  return finishDay(date, today, tasks, false);
}

function finishDay(date: string, today: string, tasks: PlanTask[], isInterviewDay: boolean): PlanDay {
  return {
    date,
    label: dayLabel(date, today),
    tasks,
    minutes: tasks.reduce((s, t) => s + t.minutes, 0),
    isToday: date === today,
    isInterviewDay,
  };
}

function streak(activeDays: Set<string>, today: string): number {
  let d = activeDays.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (activeDays.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/** Full plan view (null when the user has no plan). */
export function getPlanView(userId: string, tz: string, now = Date.now()): PrepPlanView | null {
  const row = getPlanRow(userId);
  if (!row) return null;
  const plan = toRecord(row);
  const today = localDate(now, tz);
  const created = localDate(plan.createdAt, tz);
  const daysLeft = plan.interviewDate ? daysBetween(today, plan.interviewDate) : null;
  const answered = loadAnsweredItems(userId);
  const mastery = getMastery(userId, { roleId: plan.roleId, targetLevel: plan.targetLevel, now, answered });
  // "due today" = due now or later today in the user's day
  const dueToday = (c: ReviewCard) => c.status === "due" || (c.status === "upcoming" && localDate(c.dueAt, tz) <= today);
  const due = mastery.review.filter(dueToday);
  const dueByDate = new Map<string, number>();
  for (const c of mastery.review) {
    if (c.status !== "upcoming" || dueToday(c)) continue;
    const d = localDate(c.dueAt, tz);
    dueByDate.set(d, (dueByDate.get(d) ?? 0) + 1);
  }
  const since = new Date(now - 60 * DAY_MS).toISOString();
  const activity = loadActivity(userId, tz, since, answered.items);

  const study = studyDays(plan.hoursPerWeek);
  let onsiteDate: string | null = null;
  if (plan.interviewDate && daysLeft != null && daysLeft >= 5) onsiteDate = daysUntilNextStudy(addDays(plan.interviewDate, -4), study);
  else if (!plan.interviewDate) onsiteDate = daysUntilNextStudy(addDays(created, 21), study);
  if (onsiteDate && onsiteDate < today) onsiteDate = null;

  const ctx: ScheduleCtx = {
    plan,
    today,
    topics: mastery.topics,
    due,
    dueByDate,
    activity,
    done: row.done ?? {},
    stories: storyGap(userId),
    onsiteDate,
  };
  // study-day index counted from the plan's start, so topic rotation is stable day to day
  const studyIndexOf = (date: string) => {
    let n = 0;
    for (let d = created; d < date; d = addDays(d, 1)) if (study.includes(weekday(d))) n++;
    return n;
  };
  const week: PlanDay[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    if (plan.interviewDate && date > plan.interviewDate) break;
    week.push(buildDay(ctx, date, studyIndexOf(date)));
  }
  const todayDay = week[0] ?? finishDay(today, today, [], false);

  // minutes this week (Mon-based)
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  let minutesThisWeek = 0;
  for (let d = monday; d <= today; d = addDays(d, 1)) minutesThisWeek += activity.minutesByDay.get(d) ?? 0;

  return {
    plan,
    roleLabel: rolePreset(plan.roleId).label,
    daysLeft,
    today: todayDay,
    week,
    forecast: forecastFor(mastery.topics, plan, today, daysLeft),
    topics: mastery.topics,
    review: {
      due,
      upcoming: mastery.review.filter((c) => c.status === "upcoming" && !dueToday(c)).length,
      cleared: mastery.review.filter((c) => c.status === "cleared").length,
    },
    stats: {
      streakDays: streak(activity.activeDays, today),
      minutesThisWeek: Math.round(minutesThisWeek),
      targetMinutesThisWeek: plan.hoursPerWeek * 60,
    },
  };
}

/** Compact data for the dashboard card. */
export function getTodaySummary(
  userId: string,
  tz: string,
): { hasPlan: false; dueReviews: number } | { hasPlan: true; view: PrepPlanView } {
  const view = getPlanView(userId, tz);
  if (view) return { hasPlan: true, view };
  const mastery = getMastery(userId);
  return { hasPlan: false, dueReviews: mastery.review.filter((c) => c.status === "due").length };
}
