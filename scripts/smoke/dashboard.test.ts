/**
 * Dashboard data (src/server/report/dashboard.ts), offline: resumable vs finished sessions, stats that keep
 * practice out of the mock average, "Next up" from the latest report that has an answered question, and one
 * "solved" rule shared by the engine, the report, the progress page and the dashboard.
 */
import { eq as dEq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { beginInterview, createInterview, getInterviewState, nextItem, revealAssist, submitItem } from "@/server/engine";
import { getDashboardData } from "@/server/report/dashboard";
import { getStoredReport } from "@/server/report";
import { getProgress } from "@/server/progress";
import * as A from "./lib/assert";
import { defineSuite, pendingFix, sourceHas } from "./lib/harness";
import { activeItem, createUser, finishInterview, goodOfflineResponse, interviewRow, itemRows, playSession, requireRunner } from "./lib/fixture";

const FX1_4 = "FX1.4 one 'solved' rule (progress/activity.ts + report/dashboard.ts also required !assist.solution)";
const fx14Landed = () => !sourceHas("src/server/progress/activity.ts", /assist\?\.solution/) && !sourceHas("src/server/report/dashboard.ts", /sawSolution/);
const FX1_11 = "FX1.11 dashboard 'Next up' must use the latest report with ≥ 1 answered item";
const fx111Landed = () => sourceHas("src/server/report/dashboard.ts", /Next up[^\n]*answered|answered[^\n]*Next up/i);

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default defineSuite("dashboard", ({ test }) => {
  test("sessions, resumable sessions and stats", async () => {
    const { user } = await createUser({ roleId: "ml", resume: true });
    const oa = await playSession(user, { mode: "oa", roleId: "ml" }, { answers: 3 });
    await pause(5);
    const practice = await playSession(user, { mode: "practice", roleId: "ml", practice: { difficulty: "easy", kinds: ["mcq"], topics: [] } }, { answers: 3 });
    await pause(5);
    const live = await playSession(user, { mode: "technical", roleId: "ml" }, { answers: 1, finish: false });

    const d = getDashboardData(user.id);
    A.deepEq(d.active.map((a) => a.id), [live], "the running session is resumable");
    const act = d.active[0];
    A.eq(act.answered, 1, "answered so far");
    A.eq(act.total, interviewRow(live).plan.length, "planned questions");
    A.eq(act.timed, true, "timed");
    A.deepEq(d.sessions.map((s) => s.id), [practice, oa], "finished sessions, newest first");

    const oaReport = A.some(getStoredReport(oa), "OA report");
    const oaRow = d.sessions.find((s) => s.id === oa)!;
    A.eq(oaRow.overall, oaReport.overall, "mock score from its report");
    A.eq(oaRow.practice, null, "mock sessions carry no practice block");
    const pRow = d.sessions.find((s) => s.id === practice)!;
    A.eq(pRow.overall, null, "practice has no pass / fail score");
    const pReport = A.some(getStoredReport(practice)?.practice, "practice report");
    A.deepEq([pRow.practice?.answered, pRow.practice?.solved], [pReport.attempted, pReport.solved], "practice row from its report");

    A.eq(d.stats.completed, 2, "completed sessions");
    A.eq(d.stats.avgScore, oaReport.overall, "the average ignores practice");
    A.eq(d.stats.practiceAnswered, pReport.attempted, "practice answered");
    A.deepEq(d.trend.map((t) => t.id), [oa], "trend = scored mock interviews");
    A.eq(d.profile.roleId, "ml", "profile role");
    A.eq(d.profile.hasResume, true, "resume detected");
    A.ok(d.profile.topSkills.length > 0, "top skills from the resume");
    A.some(d.nextUp, "next up from the latest report");

    const fresh = (await createUser({ roleId: "frontend" })).user;
    const empty = getDashboardData(fresh.id);
    A.deepEq([empty.active.length, empty.sessions.length, empty.stats.completed, empty.stats.avgScore, empty.nextUp], [0, 0, 0, null, null], "a new user");
  }, { timeoutMs: 30_000 });

  test("an expired timed session is never offered as resumable", async () => {
    const { user } = await createUser({ roleId: "frontend" });
    const { id } = await createInterview(user, { mode: "technical", roleId: "frontend", durationMin: 45 });
    beginInterview(user.id, id);
    const warm = A.some(activeItem(id), "warm-up");
    await submitItem(user.id, id, { itemId: warm.id, response: goodOfflineResponse(warm)! });
    // shift the clock start back past the end (+ grace): the dashboard finalizes it instead of offering "Resume"
    const back = new Date(Date.parse(interviewRow(id).startedAt) - 2 * 60 * 60_000).toISOString();
    db.update(schema.interviews).set({ startedAt: back }).where(dEq(schema.interviews.id, id)).run();
    const d = getDashboardData(user.id);
    A.eq(d.active.length, 0, "nothing to resume");
    A.eq(interviewRow(id).status, "completed", "finalized on the way");
    A.ok(d.sessions.some((s) => s.id === id), "listed with the finished sessions");
  });

  test("'Next up' comes from the latest report with an answered question", () =>
    pendingFix(FX1_11, fx111Landed, async () => {
      const { user } = await createUser({ roleId: "ml" });
      const answered = await playSession(user, { mode: "oa", roleId: "ml" }, { answers: 3 });
      await pause(5);
      const empty = await playSession(user, { mode: "technical", roleId: "ml" }, { answers: 0 }); // newer, nothing answered
      A.ok(getStoredReport(empty) !== null, "the empty session has a report too (precondition)");
      A.eq(getDashboardData(user.id).nextUp?.interviewId, answered, "an empty session never becomes 'Next up'");
    }));

  test("one 'solved' rule: a solve followed by viewing the solution counts everywhere", () =>
    pendingFix(FX1_4, fx14Landed, async () => {
      await requireRunner();
      const { user } = await createUser({ roleId: "frontend" });
      const { id } = await createInterview(user, { mode: "practice", roleId: "frontend", practice: { difficulty: "easy", kinds: ["coding"], topics: [] } });
      const coding = A.some(activeItem(id), "coding question");
      // a real (failing) attempt gives the item an evaluation; then record it as solved on a later attempt
      // (the reference submit benchmarks complexity for ~5–10 s, so the solve itself is simulated)
      await submitItem(user.id, id, { itemId: coding.id, response: { kind: "coding", language: "python", code: "print(0)\n" } });
      db.update(schema.interviewItems).set({ score: 0.9 }).where(dEq(schema.interviewItems.id, coding.id)).run();
      A.some((await revealAssist(user.id, id, { itemId: coding.id, what: "solution" })).solution, "solution viewed after the solve");
      await nextItem(user.id, id, { itemId: coding.id });
      const report = await finishInterview(id);
      A.eq(itemRows(id).find((i) => i.id === coding.id)?.status, "submitted", "closed with its best attempt");

      const engine = A.some((await getInterviewState(user.id, id)).practiceStats, "engine stats").solved;
      const counts = {
        engine,
        report: A.some(report.practice, "practice report").solved,
        progress: getProgress(user.id, { tz: "UTC", weekGoal: 5 }).totals.solved,
        dashboard: getDashboardData(user.id).stats.practiceSolved,
      };
      A.deepEq(counts, { engine: 1, report: 1, progress: 1, dashboard: 1 }, "every module counts the solve");
    }), { timeoutMs: 30_000 });
});
