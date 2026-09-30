/**
 * Prep module, offline: topic mastery + review queue, prep plans, learn-from-a-mistake explanations (template
 * fallback), the STAR story bank (CRUD + heuristic feedback + resume drafts), behavioral question sets and
 * the virtual onsite loop — plus the prep items of docs/wip/fixlists.md (plan focus per role, calendar-date
 * validation, mock tasks that tick on completion, one interview per onsite round under concurrent starts).
 */
import { and, eq as dEq, ne } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { createInterview, submitItem } from "@/server/engine";
import type { User } from "@/server/db/schema";
import {
  buildBehavioralSet,
  createLoop,
  createStory,
  deletePlan,
  deleteStory,
  draftStoriesFromResume,
  explainItem,
  finishLoop,
  getLoop,
  getMastery,
  getPlan,
  getPlanView,
  getReviewItem,
  getStory,
  listStories,
  markReviewed,
  previewRounds,
  savePlan,
  setTaskDone,
  startRound,
  storyBank,
  storyFeedback,
  StoryInputSchema,
  updateStory,
} from "@/server/prep";
import { PlanInputSchema, getPlanRow } from "@/server/prep/plan";
import { rolePreset } from "@/lib/roles";
import type { PrepPlanInput } from "@/lib/prep";
import * as A from "./lib/assert";
import { defineSuite, pendingFix, skipTest, sourceHas } from "./lib/harness";
import { activeItem, createUser, finishInterview, goodOfflineResponse, itemRows, playSession } from "./lib/fixture";

const DAY = 86_400_000;
const HOUR = 3_600_000;

// fixes in flight (docs/wip/fixlists.md) — markers say whether each is on disk (see pendingFix)
const FX1_6 = "FX1.6 prep/mastery.ts getMastery applies plan focus topics regardless of role";
const fx16Landed = () => sourceHas("src/server/prep/mastery.ts", /plan\.roleId\s*===\s*roleId|roleId\s*===\s*plan\.roleId/);
const FX1_9_DATES = "FX1.9 prep/plan.ts accepts impossible calendar dates";
const fx19DatesLanded = () => sourceHas("src/server/prep/plan.ts", /calendar|isRealDate|validDate|isValidDate/i);
const FX1_9_MOCK = "FX1.9 prep/plan.ts mock / onsite tasks tick done on CREATE (need completed)";
const fx19MockLanded = () => sourceHas("src/server/prep/plan.ts", /schema\.interviews\.status|schema\.onsiteLoops\.status/);
const FX1_9_RACE = "FX1.9 prep/onsite.ts startRound race (atomic read-modify-write)";
const fx19RaceLanded = () => sourceHas("src/server/prep/onsite.ts", /function startRound[\s\S]{0,1500}(?:transaction|starting|inFlight|claim)/i);

/** The next Saturday (UTC noon) on or after today — the weekly mock's day for a 6 h/week plan. */
function nextSaturdayNoon(): number {
  const now = new Date();
  const ahead = (6 - now.getUTCDay() + 7) % 7;
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ahead, 12);
}
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export default defineSuite("prep", ({ test, before }) => {
  let user: User;
  let other: User;
  let sessionId: string;

  before(async () => {
    user = (await createUser({ name: "Arjun Rao", roleId: "ml", resume: true })).user;
    other = (await createUser({ roleId: "ml" })).user;
    // an OA with every other MCQ wrong + skipped coding → misses for the review queue
    sessionId = await playSession(user, { mode: "oa", roleId: "ml" }, { answers: 5, wrongMcq: true });
  });

  test("getMastery: topics from answered items + review queue of misses", async () => {
    const m = getMastery(user.id, { roleId: "ml" });
    A.eq(m.roleId, "ml", "role");
    A.inRange(m.targetLevel, 1, 5, "target level");
    const practiced = m.topics.filter((t) => t.attempts > 0);
    A.ok(practiced.length > 0, "answered items feed topic mastery");
    for (const t of m.topics) {
      A.inRange(t.level, 0, 1, `${t.topicId} level`);
      A.inRange(t.confidence, 0, 1, `${t.topicId} confidence`);
      A.ok(t.solved <= t.attempts, `${t.topicId} solved ≤ attempts`);
      A.includes(["new", "weak", "developing", "strong"], t.status, `${t.topicId} status`);
      A.match(t.practiceHref, /^\/interview\/new\?/, `${t.topicId} practice link`);
    }
    for (const id of rolePreset("ml").practiceTopics) A.ok(m.topics.some((t) => t.topicId === id), `role topic ${id} listed`);

    const mine = new Set(itemRows(sessionId).map((i) => i.id));
    A.ok(m.review.length > 0, "misses are queued for review");
    for (const c of m.review) {
      A.ok(mine.has(c.itemId), "review cards point at the user's own items");
      A.includes(["due", "upcoming", "cleared"], c.status, "card status");
      A.includes(["wrong", "partial", "skipped"], c.reason, "card reason");
    }
    const later = getMastery(user.id, { roleId: "ml", now: Date.now() + 30 * DAY });
    A.ok(later.review.some((c) => c.status === "due"), "misses come due later");

    const card = m.review[0];
    markReviewed(user.id, card.itemId, "knew");
    const after = getMastery(user.id, { roleId: "ml" }).review.find((c) => c.itemId === card.itemId);
    A.eq(after?.reps, 1, "a 'knew' review counts as a repetition");
    await A.rejectsStatus(() => markReviewed(other.id, card.itemId, "knew"), 404, "someone else's item");

    const fresh = getMastery(other.id, { roleId: "frontend" });
    A.ok(fresh.topics.every((t) => t.attempts === 0 && t.status === "new"), "no answers → all topics new");
    A.eq(fresh.review.length, 0, "no answers → empty review queue");
  });

  test("learn from a mistake: template explanation offline", async () => {
    const missed = getMastery(user.id, { roleId: "ml" }).review.find((c) => c.reason !== "skipped") ?? getMastery(user.id).review[0];
    A.ok(missed, "a missed item");
    const view = getReviewItem(user.id, missed.itemId);
    A.eq(view.itemId, missed.itemId, "review item view");
    const ex = await explainItem(user.id, missed.itemId);
    A.eq(ex.generatedBy, "template", "offline explanation is the template");
    A.ok(ex.keyIdea.length > 10, "key idea");
    A.match(ex.similar.href, /^\/interview\/new\?/, "practice-similar link");
    if (ex.kind === "mcq") A.ok((ex.modelAnswer ?? []).length > 0, "MCQ model answer = the key");
    await A.rejectsStatus(() => explainItem(other.id, missed.itemId), 404, "someone else's item");

    const u = (await createUser({ roleId: "ml" })).user;
    const live = await playSession(u, { mode: "technical", roleId: "ml" }, { answers: 0, finish: false });
    await A.rejectsStatus(() => explainItem(u.id, activeItem(live)!.id), 409, "active items are not explained yet");
  });

  test("prep plan: save, view, tick, validate, delete", async () => {
    const u = (await createUser({ roleId: "ml", resume: true })).user;
    const date = isoDay(Date.now() + 21 * DAY);
    const rec = await savePlan(u.id, { roleId: "ml", interviewDate: date, hoursPerWeek: 6 }, "UTC");
    A.eq(rec.roleId, "ml", "role");
    A.eq(rec.interviewDate, date, "date");
    A.ok(rec.focusTopics.length > 0, "focus topics");
    for (const t of rec.focusTopics) A.includes(rolePreset("ml").practiceTopics, t, "focus from the role preset (no JD)");
    const view = A.some(getPlanView(u.id, "UTC"), "plan view");
    A.eq(view.week.length, 7, "a week of days");
    A.ok(view.today.isToday, "today first");
    A.inRange(view.daysLeft ?? -1, 20, 21, "days left");
    A.inRange(view.forecast.now, 0, 100, "forecast");
    const task = view.week.flatMap((d) => d.tasks)[0];
    A.ok(task, "the plan schedules tasks");
    setTaskDone(u.id, task.id, true);
    A.ok(A.some(getPlan(u.id), "plan").createdAt.length > 0, "plan stored");
    A.ok(task.id in getPlanRow(u.id)!.done, "task ticked");
    setTaskDone(u.id, task.id, false);
    A.ok(!(task.id in getPlanRow(u.id)!.done), "task unticked");

    await A.rejectsStatus(() => savePlan(u.id, { roleId: "ml", interviewDate: isoDay(Date.now() - 3 * DAY), hoursPerWeek: 6 }, "UTC"), 400, "past date");
    await A.rejectsStatus(() => savePlan(u.id, { roleId: "ml", interviewDate: isoDay(Date.now() + 400 * DAY), hoursPerWeek: 6 }, "UTC"), 400, "> a year out");

    const jd = "Senior Machine Learning Engineer. You will build PyTorch models, run A/B testing, write SQL and deploy on Kubernetes. Strong statistics and hypothesis testing.";
    const withJd = await savePlan(u.id, { roleId: "ml", interviewDate: null, hoursPerWeek: 4, jobDescription: jd }, "UTC");
    A.ok(withJd.jdSkills.length > 0, `job description skills read offline (${withJd.jdSkills.join(", ")})`);
    A.eq(withJd.targetLevel, 4, "'Senior' in the JD → target level 4");
    A.eq(withJd.interviewDate, null, "open-ended plan");

    deletePlan(u.id);
    A.eq(getPlan(u.id), null, "deleted");
    A.eq(getPlanView(u.id, "UTC"), null, "no view without a plan");
  });

  test("mastery: a plan's focus topics apply only to the plan's role", () =>
    pendingFix(FX1_6, fx16Landed, async () => {
      const u = (await createUser({ roleId: "ml" })).user;
      const plan = await savePlan(u.id, { roleId: "ml", interviewDate: null, hoursPerWeek: 6 }, "UTC");
      const frontend = rolePreset("frontend").practiceTopics as readonly string[];
      if (!plan.focusTopics.some((t) => !frontend.includes(t))) skipTest("precondition: the ML plan's focus overlaps the frontend preset entirely");
      const mine = getMastery(u.id, { roleId: "ml" }).topics.filter((t) => t.focus).map((t) => t.topicId);
      A.deepEq([...mine].sort(), [...plan.focusTopics].sort(), "the plan's role uses the plan's focus");
      const other = getMastery(u.id, { roleId: "frontend" }).topics.filter((t) => t.focus).map((t) => t.topicId);
      A.ok(other.length > 0, "the frontend view has focus topics");
      A.deepEq(other.filter((t) => !frontend.includes(t)), [], "no ML plan focus on the frontend view");
    }));

  test("plan: impossible calendar dates are rejected", () =>
    pendingFix(FX1_9_DATES, fx19DatesLanded, async () => {
      const u = (await createUser({ roleId: "ml" })).user;
      const year = new Date().getUTCFullYear() + 1;
      for (const bad of [`${year}-02-30`, `${year}-04-31`, `${year}-00-10`, `${year}-06-00`]) {
        const input: PrepPlanInput = { roleId: "ml", interviewDate: bad, hoursPerWeek: 6 };
        if (!PlanInputSchema.safeParse(input).success) continue; // rejected by the schema: fine
        await A.rejectsStatus(() => savePlan(u.id, input, "UTC"), 400, `${bad} rejected`);
      }
      A.eq(getPlan(u.id), null, "nothing was saved");
    }));

  test("plan: the weekly mock ticks only once a mock is completed", () =>
    pendingFix(FX1_9_MOCK, fx19MockLanded, async () => {
      const u = (await createUser({ roleId: "ml" })).user;
      await savePlan(u.id, { roleId: "ml", interviewDate: null, hoursPerWeek: 6 }, "UTC");
      const sat = nextSaturdayNoon();
      const mock = () => getPlanView(u.id, "UTC", sat + HOUR)?.today.tasks.find((t) => t.kind === "mock");
      A.eq(A.some(mock(), "a mock task on the last study day").done, false, "not done before any session");
      const { id } = await createInterview(u, { mode: "technical", roleId: "ml" });
      const at = (ms: number) => new Date(sat + ms).toISOString();
      db.update(schema.interviews).set({ startedAt: at(0) }).where(dEq(schema.interviews.id, id)).run();
      A.eq(mock()?.done, false, "creating (starting) a mock doesn't tick it");
      const warm = A.some(activeItem(id), "warm-up");
      await submitItem(u.id, id, { itemId: warm.id, response: goodOfflineResponse(warm)! });
      await finishInterview(id);
      db.update(schema.interviews).set({ startedAt: at(0), endedAt: at(40 * 60_000) }).where(dEq(schema.interviews.id, id)).run();
      A.eq(mock()?.done, true, "a completed mock ticks it");
    }));

  test("story bank: CRUD, coverage, heuristic feedback, ownership", async () => {
    const u = (await createUser({ roleId: "backend", resume: true })).user;
    const input = {
      title: "Fixing duplicate orders",
      competencies: ["ownership", "conflict"] as ("ownership" | "conflict")[],
      situation: "Our order service wrote duplicate records during Kafka rebalances.",
      task: "I owned the fix even though the consumer belonged to another team.",
      action: "I added idempotent writes keyed by event id, bounded retries and a replay test, and walked the other team through it.",
      result: "Duplicates dropped by 97% and the on-call pages for it stopped within a week.",
      reflection: "I now design consumers for at-least-once delivery from day one.",
    };
    A.ok(StoryInputSchema.safeParse(input).success, "input validates");
    A.ok(!StoryInputSchema.safeParse({ ...input, title: " " }).success, "empty title rejected");
    const s = createStory(u.id, input);
    A.eq(s.title, input.title, "created");
    A.eq(listStories(u.id).length, 1, "listed");
    const bank = storyBank(u.id);
    A.includes(bank.coverage.find((c) => c.id === "conflict")!.storyIds, s.id, "coverage map");
    A.eq(bank.hasResume, true, "resume detected");

    const fb = await storyFeedback(u.id, s.id);
    const f = A.some(fb.feedback, "feedback stored");
    A.eq(f.generatedBy, "template", "offline feedback is the heuristic rubric");
    A.inRange(f.score, 0, 100, "feedback score");
    A.eq(f.quantified, true, "'97%' counts as a measurable result");

    const renamed = updateStory(u.id, s.id, { title: "Duplicate orders" });
    A.ok(renamed.feedback !== null, "a title change keeps the feedback");
    const edited = updateStory(u.id, s.id, { result: "Duplicates stopped." });
    A.eq(edited.feedback, null, "a body change drops stale feedback");

    await A.rejectsStatus(() => getStory(other.id, s.id), 404, "someone else's story");
    await A.rejectsStatus(() => deleteStory(other.id, s.id), 404, "can't delete someone else's story");
    deleteStory(u.id, s.id);
    await A.rejectsStatus(() => getStory(u.id, s.id), 404, "deleted");

    const drafts = await draftStoriesFromResume(u.id, 2);
    A.ok(drafts.length >= 1 && drafts.every((d) => d.source === "resume"), "offline drafts from the resume");
    await A.rejectsStatus(() => draftStoriesFromResume(other.id, 2), 400, "no resume → 400");
  });

  test("behavioral question set leans on the story bank", async () => {
    const u = (await createUser({ roleId: "swe" })).user;
    createStory(u.id, { title: "Led the migration", competencies: ["leadership"], situation: "a", task: "b", action: "c", result: "d", reflection: "" });
    const qs = await buildBehavioralSet({ userId: u.id, roleId: "swe", count: 4 });
    A.eq(qs.length, 4, "four questions");
    A.eq(new Set(qs.map((q) => q.id)).size, 4, "distinct questions");
    for (const q of qs) {
      A.eq(q.kind, "conceptual", "STAR questions are conceptual items");
      A.ok(q.rubric.length >= 3 && q.prompt.length > 20, "rubric + prompt");
    }
    A.ok(qs.some((q) => q.topics.includes("leadership")), "a backed competency is asked");
  });

  test("virtual onsite: create, start a round, sync on finish, debrief", async () => {
    const u = (await createUser({ roleId: "ml", resume: true })).user;
    const preview = previewRounds(u.id);
    A.ok(preview.ml.length >= 3 && preview.frontend.length >= 3, "rounds preview for every role");
    const loop = createLoop(u, { roleId: "ml" });
    A.eq(loop.status, "active", "active loop");
    A.eq(loop.next, loop.rounds[0].key, "first round is next");
    const { interviewId } = await startRound(u, loop.id, loop.rounds[0].key);
    A.eq((await startRound(u, loop.id, loop.rounds[0].key)).interviewId, interviewId, "starting again resumes the same round");
    if (loop.rounds[1]) await A.rejectsStatus(() => startRound(u, loop.id, loop.rounds[1].key), 409, "one round at a time");
    await A.rejectsStatus(() => finishLoop(u.id, loop.id), 409, "can't finish mid-round");
    await finishInterview(interviewId);
    const synced = getLoop(u.id, loop.id);
    const r0 = synced.rounds[0];
    A.eq(r0.status, "completed", "round completes with its interview");
    A.inRange(r0.score ?? -1, 0, 100, "round score from the report");
    A.ok(r0.verdict !== null, "round verdict");
    const done = await finishLoop(u.id, loop.id);
    A.eq(done.status, "completed", "loop completed");
    A.some(done.debrief, "debrief written (template offline)");
    A.ok(done.rounds.slice(1).every((r) => r.status === "skipped"), "remaining rounds skipped");
    await A.rejectsStatus(() => getLoop(other.id, loop.id), 404, "someone else's loop");
  }, { timeoutMs: 30_000 });

  test("onsite: two concurrent starts of a round open one interview", () =>
    pendingFix(FX1_9_RACE, fx19RaceLanded, async () => {
      const u = (await createUser({ roleId: "ml", resume: true })).user;
      const loop = createLoop(u, { roleId: "ml" });
      const key = loop.rounds[0].key;
      const results = await Promise.allSettled([startRound(u, loop.id, key), startRound(u, loop.id, key)]);
      const ids = new Set(results.flatMap((r) => (r.status === "fulfilled" ? [r.value.interviewId] : [])));
      A.eq(ids.size, 1, `every successful start returns the same interview (${[...ids].join(", ")})`);
      for (const r of results) if (r.status === "rejected") A.eq((r.reason as { status?: number }).status, 409, "a losing start is a 409");
      const live = db
        .select({ id: schema.interviews.id })
        .from(schema.interviews)
        .where(and(dEq(schema.interviews.userId, u.id), ne(schema.interviews.status, "abandoned")))
        .all();
      A.eq(live.length, 1, "one interview for the round");
      A.eq(getLoop(u.id, loop.id).rounds[0].interviewId, [...ids][0], "the round points at it");
    }));
});
