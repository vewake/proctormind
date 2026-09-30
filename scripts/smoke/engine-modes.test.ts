/**
 * Interview engine, offline (curated bank only): plan shapes for every mode × an ML and a frontend role,
 * create → begin → submit → next → finish, practice rotation / settings / reveal gates / hint ladder /
 * penalties / stats, lazy finalization of stale sessions, and (docs/wip/fixlists.md) the last spoken answer
 * graded on finish, the server-side clock, the pre-Begin question embargo, offline STAR grading and review
 * rotation in practice.
 */
import { eq as dEq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { User } from "@/server/db/schema";
import {
  analyzeProctorFrame,
  beginInterview,
  createInterview,
  finalizeStaleSessions,
  getInterviewState,
  listInterviews,
  nextItem,
  practiceScore,
  practiceSuggestion,
  readEngineState,
  recordProctorEvent,
  revealAssist,
  runCode,
  saveDraft,
  submitItem,
  updatePracticeSettings,
} from "@/server/engine";
import { buildPlan } from "@/server/engine/plan";
import { candidateProfileFor } from "@/server/engine/materialize";
import { APTITUDE_CATEGORIES } from "@/server/engine/vocab";
import { getProfile } from "@/server/queries";
import { getStoredReport } from "@/server/report";
import { rolePreset } from "@/lib/roles";
import type { CreateInterviewRequest, InterviewMode, ItemKind, McqCategory, PracticeSettings, RoleId } from "@/lib/types";
import * as A from "./lib/assert";
import { defineSuite, pendingFix, sourceHas } from "./lib/harness";
import {
  activeItem,
  addTurn,
  ageInterview,
  createUser,
  finishInterview,
  goodOfflineResponse,
  interviewRow,
  itemRows,
  requireRunner,
  wrongChoice,
} from "./lib/fixture";

const ROLES: RoleId[] = ["ml", "frontend"];
const MODES: InterviewMode[] = ["oa", "technical", "resume", "behavioral", "practice"];
const MIXED: PracticeSettings = { difficulty: "medium", kinds: ["coding", "mcq", "conceptual"], topics: [] };

/** A textbook STAR answer (situation, own actions, measurable result, reflection). */
const STAR =
  "When I was at Acme last year our checkout service kept timing out during a launch and I was responsible for the fix. " +
  "I profiled the slow queries, I added an index and a cache, and I wrote a runbook for the on-call team. " +
  "As a result p99 latency dropped from 2 seconds to 300 milliseconds and errors fell by 80 percent. " +
  "I learned to load test before launches, and next time I would set up alerts earlier.";
const VAGUE = "I think teamwork is really important and I always try my best to communicate well with everyone.";

// fixes in flight (docs/wip/fixlists.md) — markers say whether each is on disk (see pendingFix)
const LIFECYCLE = "src/server/engine/lifecycle.ts";
const FX1_1 = "FX1.1 last spoken conceptual answer scored 0 when the session finishes on it";
const fx11Landed = () => sourceHas(LIFECYCLE, /async function settleActive[\s\S]{0,800}gradeSpokenAnswer/);
const FX1_7 = "FX1.7 offline behavioral grading always 0 (engine/grading.ts STAR heuristic)";
const fx17Landed = () => sourceHas("src/server/engine/grading.ts", /function gradeStar/);
const FX1_9 = "FX1.9 engine/practice.ts reviewMissed re-serves behavioral/resume items";
const fx19Landed = () => sourceHas("src/server/engine/practice.ts", /function reviewMissed[\s\S]{0,2500}behavioral/);
const FX1_10 = "FX1.10 timed sessions: time's up enforced in submit/run/next; question withheld before Begin";
const fx110Landed = () => sourceHas(LIFECYCLE, /assertClockRunning/) && sourceHas(LIFECYCLE, /withholdUntilBegin/);

async function newUser(roleId: RoleId, resume = true): Promise<User> {
  return (await createUser({ roleId, resume })).user;
}

function req(mode: InterviewMode, roleId: RoleId, extra: Partial<CreateInterviewRequest> = {}): CreateInterviewRequest {
  return { mode, roleId, ...(mode === "practice" ? { practice: MIXED } : {}), ...extra };
}

/** Move past the active item (the client passes the id it is on, so it's never the double-click guard). */
async function skipCurrent(userId: string, interviewId: string) {
  const cur = activeItem(interviewId);
  return nextItem(userId, interviewId, cur ? { itemId: cur.id } : {});
}

export default defineSuite("engine-modes", ({ test }) => {
  test("plan shapes per mode × role (buildPlan)", async () => {
    for (const roleId of ROLES) {
      const user = await newUser(roleId);
      const cp = candidateProfileFor(getProfile(user.id), { roleId, targetRole: rolePreset(roleId).label });
      const roleCats = Object.entries(rolePreset(roleId).mcqCategories)
        .filter(([, w]) => (w ?? 0) > 0)
        .map(([c]) => c);

      const oa = buildPlan("oa", 60, cp, roleId);
      A.eq(oa.length, 8, `${roleId} oa/60 slot count`);
      A.deepEq([oa[0].kind, oa[0].section], ["conceptual", "warmup"], `${roleId} oa opens with a warm-up`);
      const apt = oa.filter((s) => s.section === "aptitude");
      const cs = oa.filter((s) => s.section === "cs");
      A.eq(apt.length, 3, `${roleId} oa aptitude MCQs`);
      A.ok(apt.every((s) => s.kind === "mcq" && APTITUDE_CATEGORIES.includes(s.category as McqCategory)), `${roleId} aptitude categories`);
      A.eq(cs.length, 2, `${roleId} oa CS MCQs`);
      for (const s of cs) A.includes(roleCats, s.category, `${roleId} CS MCQ category comes from the role preset`);
      A.eq(oa.filter((s) => s.kind === "coding").length, 2, `${roleId} oa coding`);
      A.eq(buildPlan("oa", 90, cp, roleId).at(-1)?.section, "conceptual", `${roleId} oa/90 closes with a conceptual`);

      A.deepEq(buildPlan("technical", 45, cp, roleId).map((s) => s.kind), ["conceptual", "coding", "coding"], `${roleId} technical/45`);
      A.deepEq(buildPlan("technical", 25, cp, roleId).map((s) => s.kind), ["conceptual", "coding"], `${roleId} technical/25`);
      A.eq(buildPlan("technical", 60, cp, roleId).length, 5, `${roleId} technical/60`);
      const resume = buildPlan("resume", 25, cp, roleId);
      A.ok(resume.length === 5 && resume.every((s) => s.kind === "conceptual" && s.section === "resume"), `${roleId} resume/25`);
      const beh = buildPlan("behavioral", 30, cp, roleId);
      A.ok(beh.length === 5 && beh.every((s) => s.kind === "conceptual" && s.section === "behavioral"), `${roleId} behavioral/30`);
      A.eq(buildPlan("practice", 0, cp, roleId).length, 0, `${roleId} practice has no fixed plan`);
    }
  });

  test("create every mode for an ML and a frontend role", async () => {
    for (const roleId of ROLES) {
      for (const mode of MODES) {
        const user = await newUser(roleId);
        const { id } = await createInterview(user, req(mode, roleId));
        const st = await getInterviewState(user.id, id);
        const label = `${roleId}/${mode}`;
        A.eq(st.status, "active", `${label} status`);
        A.eq(st.mode, mode, `${label} mode`);
        A.eq(st.roleId, roleId, `${label} roleId`);
        A.eq(st.timed, mode !== "practice", `${label} timed`);
        A.eq(st.durationMin > 0, mode !== "practice", `${label} durationMin`);
        A.eq(st.capabilities.llm, false, `${label} runs offline`);
        const cur = A.some(st.currentItem, `${label} first item materialized`);
        A.eq(cur.status, "active", `${label} first item active`);
        A.eq(cur.seq, 1, `${label} first item seq`);
        if (mode === "practice") {
          A.eq(st.totalItems, 0, `${label} practice has no total`);
          A.deepEq(st.practice, MIXED, `${label} practice settings echoed`);
          A.some(st.practiceStats, `${label} practice stats`);
        } else {
          A.eq(cur.kind, "conceptual", `${label} opens with a conceptual (warm-up / resume / STAR)`);
          A.ok(st.totalItems >= 2, `${label} totalItems ${st.totalItems}`);
        }
        if (mode === "behavioral") A.match(cur.content.title, /^Behavioral/, `${label} STAR question`);
        const state = readEngineState(interviewRow(id));
        A.eq(state.selections.length, 1, `${label} selection logged`);
        A.ok(["bank", "template", "resume-set", "review"].includes(state.selections[0].source), `${label} offline source ${state.selections[0].source}`);
      }
    }
  });

  test("next right after creation (double click) returns the same item", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, req("technical", "ml"));
    const first = A.some(activeItem(id), "first item");
    const r = await nextItem(user.id, id);
    A.eq(r.item?.id, first.id, "a bare next within 4 s of creation does not skip");
    const behind = await nextItem(user.id, id, { itemId: "it_someOtherItem" });
    A.eq(behind.item?.id, first.id, "a client that is behind gets the current item back");
    A.eq(itemRows(id).length, 1, "nothing was skipped");
  });

  test("begin moves the clock to Begin (idempotent)", async () => {
    const user = await newUser("frontend");
    const { id } = await createInterview(user, req("technical", "frontend"));
    ageInterview(id, 10 * 60_000); // 10 minutes in the lobby
    const before = Date.parse(interviewRow(id).startedAt);
    const t0 = Date.now();
    const { startedAt } = beginInterview(user.id, id);
    A.inRange(Date.parse(startedAt), t0 - 1000, Date.now() + 1000, "startedAt moved to now");
    A.ok(Date.parse(startedAt) - before > 9 * 60_000, "lobby time is not the candidate's time");
    A.eq(interviewRow(id).startedAt, startedAt, "stored");
    A.eq(activeItem(id)?.startedAt, startedAt, "the current item's clock moved too");
    A.eq(readEngineState(interviewRow(id)).begunAt, startedAt, "begunAt recorded");
    const again = beginInterview(user.id, id);
    A.eq(again.startedAt, startedAt, "second Begin is a no-op");
    await A.rejectsStatus(() => beginInterview("u_nobody", id), 404, "someone else's interview");
  });

  test("timed technical: submit / conflicts / next until done", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, req("technical", "ml", { durationMin: 45 }));
    beginInterview(user.id, id);
    const warm = A.some(activeItem(id), "warm-up");
    await A.rejectsStatus(() => submitItem(user.id, id, { itemId: warm.id, response: { kind: "mcq", choiceIndex: 0 } }), 400, "wrong response kind");
    const res = await submitItem(user.id, id, { itemId: warm.id, response: goodOfflineResponse(warm)! });
    A.eq(res.evaluation.kind, "conceptual", "graded as conceptual (keyword fallback)");
    A.eq(res.isLast, false, "warm-up is not last");
    A.ok(Number.isFinite(res.theta), "θ returned");
    await A.rejectsStatus(() => submitItem(user.id, id, { itemId: warm.id, response: goodOfflineResponse(warm)! }), 409, "double submit");
    A.eq(itemRows(id)[0].status, "submitted", "warm-up closed");
    A.ok((interviewRow(id).thetaHistory ?? []).some((h) => h.seq === warm.seq), "θ history has the warm-up");

    const kinds: ItemKind[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await nextItem(user.id, id, { itemId: activeItem(id)?.id });
      if (r.done) break;
      kinds.push(A.some(r.item, "next item").kind);
    }
    A.deepEq(kinds, ["coding", "coding"], "technical/45 serves two coding problems after the warm-up");
    A.deepEq((await nextItem(user.id, id)).done, true, "done after the plan");
    A.eq(itemRows(id).filter((i) => i.status === "skipped").length, 2, "unanswered coding items were skipped");
    A.eq(itemRows(id).filter((i) => i.score === 0 && i.status === "skipped").length, 2, "skips score 0");
  });

  test("OA: MCQs grade, θ moves, answers never leak before submit", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, req("oa", "ml"));
    await skipCurrent(user.id, id); // past the warm-up
    const mcq = A.some(activeItem(id), "an aptitude MCQ");
    A.eq(mcq.kind, "mcq", "slot 2 is an MCQ");
    const st = await getInterviewState(user.id, id);
    A.noKeys(st.currentItem, ["answerIndex", "explanation"], "active MCQ view");
    const theta0 = interviewRow(id).theta;
    const right = await submitItem(user.id, id, { itemId: mcq.id, response: goodOfflineResponse(mcq)! });
    A.ok(right.evaluation.kind === "mcq" && right.evaluation.correct, "correct answer graded correct");
    A.ok(right.theta > theta0, `θ rises after a correct answer (${theta0} → ${right.theta})`);
    A.eq(itemRows(id)[1].score, 1, "MCQ score 1");
    const next = await nextItem(user.id, id, { itemId: mcq.id });
    const mcq2 = A.some(next.item, "second MCQ");
    const row2 = itemRows(id).find((i) => i.id === mcq2.id)!;
    const wrong = await submitItem(user.id, id, { itemId: row2.id, response: wrongChoice(row2) });
    A.ok(wrong.evaluation.kind === "mcq" && !wrong.evaluation.correct, "wrong answer graded wrong");
    A.ok(wrong.evaluation.kind === "mcq" && wrong.evaluation.answerIndex != null, "the key comes back after submit");
    await A.rejectsStatus(
      () => submitItem(user.id, id, { itemId: row2.id, response: { kind: "mcq", choiceIndex: 99 } }),
      409,
      "closed item rejects further submits",
    );
  });

  test("practice serves items across kinds (ML, mixed)", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, req("practice", "ml"));
    const seen = new Set<ItemKind>([A.some(activeItem(id), "first").kind]);
    for (let i = 0; i < 6; i++) {
      const r = await skipCurrent(user.id, id);
      A.eq(r.done, false, "practice never runs out offline");
      A.some(r.practiceStats, "stats come back on next");
      seen.add(A.some(r.item, "item").kind);
    }
    A.deepEq([...seen].sort(), ["coding", "conceptual", "mcq"], "all three kinds served");
    const state = readEngineState(interviewRow(id));
    A.eq(state.slots.length, itemRows(id).length, "one slot appended per item");
    A.ok(state.selections.every((s) => s.topic), "every practice selection logs a topic");
    for (const it of itemRows(id)) A.inRange(it.difficulty, 1, 5, "difficulty");
    const st = await getInterviewState(user.id, id);
    A.eq(st.timed, false, "practice is untimed");
    A.eq(st.durationMin, 0, "durationMin 0");
  });

  test("practice settings patch applies from the next question", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, req("practice", "ml"));
    const current = A.some(activeItem(id), "current");
    const merged = updatePracticeSettings(user.id, id, { kinds: ["mcq"], topics: ["statistics"] });
    A.deepEq(merged, { difficulty: "medium", kinds: ["mcq"], topics: ["statistics"] }, "merged settings");
    A.eq(activeItem(id)?.id, current.id, "the current question is untouched");
    A.eq(readEngineState(interviewRow(id)).practice?.mixSince, 1, "rotation restarts at the change");
    const turn = db.select().from(schema.transcriptTurns).where(dEq(schema.transcriptTurns.interviewId, id)).all();
    A.ok(turn.some((t) => t.trigger === "settings_changed" && /Statistics/.test(t.text)), "settings change noted in the transcript");
    for (let i = 0; i < 3; i++) {
      const r = await skipCurrent(user.id, id);
      const item = A.some(r.item, "next");
      A.eq(item.kind, "mcq", "only MCQs after the change");
      A.ok(item.content.kind === "mcq" && item.content.category === "statistics", `on-topic category (${item.content.kind === "mcq" ? item.content.category : "-"})`);
    }
    A.deepEq(updatePracticeSettings(user.id, id, { kinds: ["mcq"] }), merged, "same settings = no-op");
    await A.rejects(() => updatePracticeSettings(user.id, id, { kinds: [] }), "empty kinds rejected");

    const timed = await newUser("ml");
    const oa = await createInterview(timed, req("technical", "ml"));
    await A.rejectsStatus(() => updatePracticeSettings(timed.id, oa.id, { difficulty: "hard" }), 400, "mock sessions have no settings");
  });

  test("frontend practice honours topics (web MCQs)", async () => {
    const user = await newUser("frontend");
    const { id } = await createInterview(user, { mode: "practice", roleId: "frontend", practice: { difficulty: "easy", kinds: ["mcq"], topics: ["web"] } });
    const cats = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const cur = A.some(activeItem(id), "mcq");
      A.eq(cur.kind, "mcq", "MCQ only");
      if (cur.content.kind === "mcq") cats.add(cur.content.category);
      await skipCurrent(user.id, id);
    }
    A.deepEq([...cats], ["web"], "web category only");
  });

  test("reveal: solution gated (409) until an attempt; hint ladder; idempotent", async () => {
    const user = await newUser("frontend");
    const { id } = await createInterview(user, { mode: "practice", roleId: "frontend", practice: { difficulty: "medium", kinds: ["coding"], topics: [] } });
    const coding = A.some(activeItem(id), "coding item");
    A.eq(coding.kind, "coding", "coding-only practice");
    await A.rejectsStatus(() => revealAssist(user.id, id, { itemId: coding.id, what: "solution" }), 409, "solution before any attempt");
    const h1 = await revealAssist(user.id, id, { itemId: coding.id, what: "hint" });
    A.eq(h1.hints.length, 1, "first hint");
    A.eq(h1.solution, null, "no solution yet");
    const sol = await revealAssist(user.id, id, { itemId: coding.id, what: "solution" });
    const s = A.some(sol.solution, "a hint unlocks the solution");
    A.eq(s.language, "python", "reference language");
    A.ok(s.approach.length > 10 && s.time.length > 0, "approach + complexity");
    A.ok(s.code.trim().length > 20, `bank reference code shipped for ${coding.bankId}`);
    A.eq(sol.hintsExhausted, true, "solution ends the ladder");
    const after = await revealAssist(user.id, id, { itemId: coding.id, what: "hint" });
    A.eq(after.hints.length, 1, "no more hints after the solution");
    A.deepEq(await revealAssist(user.id, id, { itemId: coding.id, what: "solution" }), sol, "solution reveal is idempotent");
    A.deepEq(itemRows(id)[0].assist, sol, "assist stored on the item");

    const mock = await newUser("frontend");
    const t = await createInterview(mock, req("technical", "frontend"));
    await A.rejectsStatus(() => revealAssist(mock.id, t.id, { itemId: A.some(activeItem(t.id), "item").id, what: "hint" }), 400, "mock sessions have no hints");
  });

  test("conceptual hint ladder runs out; key points cap the score at 0.2", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, { mode: "practice", roleId: "ml", practice: { difficulty: "medium", kinds: ["conceptual"], topics: [] } });
    const item = A.some(activeItem(id), "conceptual");
    A.eq(item.kind, "conceptual", "conceptual-only practice");
    const rubric = item.instance.kind === "conceptual" ? item.instance.rubric.filter((r) => r.trim()) : [];
    A.ok(rubric.length >= 2, "rubric has points");
    let last = await revealAssist(user.id, id, { itemId: item.id, what: "hint" });
    for (let i = 1; i < rubric.length; i++) last = await revealAssist(user.id, id, { itemId: item.id, what: "hint" });
    A.eq(last.hints.length, rubric.length, "one hint per rubric point");
    A.eq(last.hintsExhausted, true, "ladder exhausted");
    const extra = await revealAssist(user.id, id, { itemId: item.id, what: "hint" });
    A.eq(extra.hints.length, rubric.length, "no hint past the end");
    const kp = await revealAssist(user.id, id, { itemId: item.id, what: "solution" });
    A.deepEq(kp.keyPoints, rubric, "key points = rubric");
    const res = await submitItem(user.id, id, { itemId: item.id, response: goodOfflineResponse(item)! });
    const row = itemRows(id)[0];
    A.eq(row.status, "active", "practice conceptual stays open after submit");
    A.ok((row.score ?? 1) <= 0.2, `score capped at 0.2 after key points (got ${row.score})`);
    A.eq(res.practiceStats?.attempted, 1, "attempted counted");
    A.eq(res.practiceStats?.solved, 0, "a capped answer is not solved");
    await skipCurrent(user.id, id);
    A.eq(itemRows(id)[0].status, "submitted", "moving on keeps the answered item as submitted");
  });

  test("practice MCQ: one nudge, hint penalty, stats", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, { mode: "practice", roleId: "ml", practice: { difficulty: "adaptive", kinds: ["mcq"], topics: [] } });
    const mcq = A.some(activeItem(id), "mcq");
    await A.rejectsStatus(() => revealAssist(user.id, id, { itemId: mcq.id, what: "solution" }), 400, "MCQs have no solution reveal");
    const nudge = await revealAssist(user.id, id, { itemId: mcq.id, what: "hint" });
    A.eq(nudge.hints.length, 1, "one nudge");
    const inst = mcq.instance.kind === "mcq" ? mcq.instance : A.fail("mcq instance");
    const letter = String.fromCharCode(65 + inst.answerIndex);
    A.noMatch(nudge.hints[0], new RegExp(`^It's not ${letter} `), "the nudge never rules out the right answer");
    A.eq((await revealAssist(user.id, id, { itemId: mcq.id, what: "hint" })).hintsExhausted, true, "only one nudge");
    const res = await submitItem(user.id, id, { itemId: mcq.id, response: goodOfflineResponse(mcq)! });
    A.eq(itemRows(id)[0].score, 0.85, "one hint → × 0.85");
    A.eq(itemRows(id)[0].status, "submitted", "practice MCQs close on submit");
    A.deepEq(res.practiceStats, { attempted: 1, solved: 1, streak: 1, bestStreak: 1 }, "stats after a solved MCQ");
    A.eq(res.isLast, false, "practice is never last");
    const next = await nextItem(user.id, id);
    const mcq2 = itemRows(id).find((i) => i.id === next.item?.id)!;
    const res2 = await submitItem(user.id, id, { itemId: mcq2.id, response: wrongChoice(mcq2) });
    A.deepEq(res2.practiceStats, { attempted: 2, solved: 1, streak: 0, bestStreak: 1 }, "a miss breaks the streak");
    await A.rejectsStatus(() => revealAssist(user.id, id, { itemId: mcq2.id, what: "hint" }), 409, "no hints on a closed item");

    A.eq(practiceScore(1, { hints: ["a", "b"], hintsExhausted: false, solution: null, keyPoints: null }), 0.7225, "two hints");
    A.eq(practiceScore(0.9, { hints: [], hintsExhausted: true, solution: null, keyPoints: ["x"] }), 0.2, "key points cap");
    A.eq(practiceScore(0.1, { hints: [], hintsExhausted: true, solution: null, keyPoints: ["x"] }), 0.1, "cap never raises a score");
    A.eq(practiceScore(1, null), 1, "no help, no penalty");

    const summary = listInterviews(user.id).find((s) => s.id === id);
    A.deepEq(summary?.practice, { difficulty: "adaptive", solved: 1, attempted: 2 }, "list summary carries practice stats");
  });

  test("practice coding submit through the runner: a failed attempt unlocks the solution", async () => {
    await requireRunner();
    const user = await newUser("frontend");
    const { id } = await createInterview(user, { mode: "practice", roleId: "frontend", practice: { difficulty: "easy", kinds: ["coding"], topics: [] } });
    const coding = A.some(activeItem(id), "coding item");
    await A.rejectsStatus(() => revealAssist(user.id, id, { itemId: coding.id, what: "solution" }), 409, "locked before any attempt");
    await A.rejectsStatus(
      () => submitItem(user.id, id, { itemId: coding.id, response: { kind: "coding", language: "python", code: "   " } }),
      400,
      "empty code",
    );
    // a wrong program: runs every test but skips complexity scaling (fast)
    const res = await submitItem(user.id, id, { itemId: coding.id, response: { kind: "coding", language: "python", code: "print(0)\n" } });
    A.ok(res.evaluation.kind === "coding", "coding evaluation");
    if (res.evaluation.kind === "coding") {
      A.ok(res.evaluation.correctness < 1, "a wrong program does not pass everything");
      A.ok(res.evaluation.run.tests.some((t) => t.hidden), "hidden tests ran");
      A.noKeys(res.evaluation.run.tests.filter((t) => t.hidden), ["input", "expected", "actual", "stderr"], "hidden test I/O never leaves the server");
    }
    const row = itemRows(id)[0];
    A.eq(row.status, "active", "practice coding stays open for retries");
    A.deepEq([res.practiceStats?.attempted, res.practiceStats?.solved], [1, 0], "attempted, not solved");
    const runs = db.select().from(schema.codeRuns).where(dEq(schema.codeRuns.itemId, coding.id)).all();
    A.eq(runs.filter((r) => r.kind === "submit").length, 1, "the submit is logged to code_runs");
    const sol = A.some((await revealAssist(user.id, id, { itemId: coding.id, what: "solution" })).solution, "a submit unlocks the solution (no hint needed)");

    if (process.env.SMOKE_FULL !== "1") return; // the reference submit benchmarks complexity (~5–10 s)
    const ref = await submitItem(user.id, id, { itemId: coding.id, response: { kind: "coding", language: "python", code: sol.code } });
    if (ref.evaluation.kind === "coding") {
      A.eq(ref.evaluation.correctness, 1, `the reference passes every test (${ref.evaluation.run.passed}/${ref.evaluation.run.total})`);
    }
    A.ok((itemRows(id)[0].score ?? 1) <= 0.2, `solution seen first → score ≤ 0.2 (got ${itemRows(id)[0].score})`);
    A.eq(ref.practiceStats?.solved, 0, "a capped solve is not counted as solved");
  }, { timeoutMs: 60_000 });

  test("drafts + proctor events (debounced, scoped to the interview)", async () => {
    const user = await newUser("frontend");
    const { id } = await createInterview(user, { mode: "practice", roleId: "frontend", practice: { difficulty: "easy", kinds: ["coding"], topics: [] } });
    const coding = A.some(activeItem(id), "coding item");
    const draft = { kind: "coding" as const, language: "javascript" as const, code: "console.log(1)" };
    saveDraft(user.id, id, { itemId: coding.id, draft });
    A.deepEq((await getInterviewState(user.id, id)).currentItem?.draft, draft, "draft restored in the room state");
    await A.rejectsStatus(() => saveDraft(user.id, id, { itemId: coding.id, draft: { kind: "mcq", choiceIndex: 0 } }), 400, "draft of the wrong kind");
    await A.rejectsStatus(() => saveDraft(user.id, id, { itemId: "it_nope", draft }), 404, "unknown item");

    const other = await newUser("frontend");
    const theirs = await createInterview(other, req("technical", "frontend"));
    const foreignItem = A.some(activeItem(theirs.id), "other user's item").id;
    recordProctorEvent(user.id, id, { type: "tab_hidden", itemId: coding.id });
    recordProctorEvent(user.id, id, { type: "tab_hidden", itemId: coding.id }); // within 1 s → collapsed
    recordProctorEvent(user.id, id, { type: "paste", itemId: foreignItem, detail: "  pasted 40 chars  " });
    const events = db.select().from(schema.proctorEvents).where(dEq(schema.proctorEvents.interviewId, id)).all();
    A.eq(events.filter((e) => e.type === "tab_hidden").length, 1, "identical events within a second collapse");
    const paste = A.some(events.find((e) => e.type === "paste"), "paste event");
    A.eq(paste.itemId, null, "an item id from another interview is dropped");
    A.eq(paste.detail, "pasted 40 chars", "detail trimmed");
    await A.rejectsStatus(() => recordProctorEvent(other.id, id, { type: "tab_hidden" }), 404, "someone else's interview");
    await A.rejectsStatus(() => analyzeProctorFrame(user.id, id, { frame: "data:text/plain;base64,AAAA" }), 400, "frames must be images");
    await A.rejectsStatus(() => analyzeProctorFrame(user.id, id, { frame: `data:image/jpeg;base64,${"A".repeat(600_000)}` }), 413, "oversized frame");
    A.deepEq(await analyzeProctorFrame(user.id, id, { frame: "data:image/jpeg;base64,AAAA" }), { ok: true }, "offline: accepted, not analysed");
  });

  test("run: custom input + sample tests (local runner)", async () => {
    await requireRunner();
    const user = await newUser("ml");
    const { id } = await createInterview(user, { mode: "practice", roleId: "ml", practice: { difficulty: "easy", kinds: ["coding"], topics: [] } });
    const coding = A.some(activeItem(id), "coding item");
    const custom = await runCode(user.id, id, { itemId: coding.id, language: "python", code: "print(input()[::-1])", customInput: "olleh\n" });
    A.eq(custom.tests[0]?.actual?.trim(), "hello", "custom input echoed through the runner");
    const sample = await runCode(user.id, id, { itemId: coding.id, language: "python", code: "print(0)" });
    A.ok(sample.tests.length > 0 && sample.tests.every((t) => !t.hidden), "run uses the visible sample tests only");
    A.deepEq(itemRows(id)[0].draft, { kind: "coding", language: "python", code: "print(0)" }, "a run saves the draft");
    const runs = db.select().from(schema.codeRuns).where(dEq(schema.codeRuns.itemId, coding.id)).all();
    A.eq(runs.filter((r) => r.kind === "run").length, 2, "runs logged");

    const mcqUser = await newUser("ml");
    const m = await createInterview(mcqUser, { mode: "practice", roleId: "ml", practice: { difficulty: "easy", kinds: ["mcq"], topics: [] } });
    await A.rejectsStatus(
      () => runCode(mcqUser.id, m.id, { itemId: activeItem(m.id)!.id, language: "python", code: "print(1)" }),
      400,
      "only coding questions run",
    );
  }, { timeoutMs: 30_000 });

  test("practice suggests an easier level after three misses in a row", async () => {
    const user = await newUser("ml");
    const { id } = await createInterview(user, { mode: "practice", roleId: "ml", practice: { difficulty: "medium", kinds: ["mcq"], topics: [] } });
    for (let i = 0; i < 3; i++) {
      A.eq(practiceSuggestion(interviewRow(id), itemRows(id)), null, `no suggestion after ${i} misses`);
      const cur = A.some(activeItem(id), "mcq");
      await submitItem(user.id, id, { itemId: cur.id, response: wrongChoice(cur) });
      await nextItem(user.id, id);
    }
    const s = A.some(practiceSuggestion(interviewRow(id), itemRows(id)), "suggestion after three misses");
    A.deepEq([s.direction, s.to], ["down", "easy"], "step down to Easy");
    updatePracticeSettings(user.id, id, { difficulty: "adaptive" });
    A.eq(practiceSuggestion(interviewRow(id), itemRows(id)), null, "adaptive never suggests (it adjusts itself)");
  });

  test("finish → report exists for every mode", async () => {
    for (const mode of MODES) {
      const user = await newUser("ml");
      const { id } = await createInterview(user, req(mode, "ml"));
      const first = A.some(activeItem(id), "first item");
      const resp = goodOfflineResponse(first);
      if (resp) await submitItem(user.id, id, { itemId: first.id, response: resp });
      const report = await finishInterview(id);
      A.eq(report.mode, mode, `${mode} report mode`);
      A.some(getStoredReport(id), `${mode} report stored`);
      A.eq(interviewRow(id).status, "completed", `${mode} completed`);
      A.eq(itemRows(id).filter((i) => i.status === "active").length, 0, `${mode} no active items left`);
      A.eq((await nextItem(user.id, id)).done, true, `${mode} next after finish is done`);
      await A.rejectsStatus(() => submitItem(user.id, id, { itemId: first.id, response: resp ?? { kind: "conceptual", text: "x" } }), 409, `${mode} submit after finish`);
    }
  }, { timeoutMs: 40_000 });

  test("finalizeStaleSessions: expired timed → completed + report; never begun → abandoned", async () => {
    const a = await newUser("ml");
    const expired = await createInterview(a, req("technical", "ml", { durationMin: 45 }));
    beginInterview(a.id, expired.id);
    const warm = A.some(activeItem(expired.id), "warm-up");
    await submitItem(a.id, expired.id, { itemId: warm.id, response: goodOfflineResponse(warm)! });
    await nextItem(a.id, expired.id, { itemId: warm.id });
    ageInterview(expired.id, 2 * 60 * 60_000);
    const start = Date.parse(interviewRow(expired.id).startedAt);
    finalizeStaleSessions(a.id);
    const row = interviewRow(expired.id);
    A.eq(row.status, "completed", "expired timed session completed");
    A.eq(Date.parse(row.endedAt ?? ""), start + 45 * 60_000, "endedAt = scheduled end, not now");
    // the last item is settled asynchronously (a spoken answer may be graded first), then the report is built
    await A.eventually(() => itemRows(expired.id).every((i) => i.status !== "active"), "active items closed", 10_000);
    await A.eventually(() => getStoredReport(expired.id) !== null, "report built in the background", 10_000);

    const b = await newUser("ml");
    const ghost = await createInterview(b, req("oa", "ml"));
    ageInterview(ghost.id, 3 * 60 * 60_000);
    finalizeStaleSessions(b.id);
    A.eq(interviewRow(ghost.id).status, "abandoned", "never begun + nothing answered → abandoned");

    const c = await newUser("ml");
    const fresh = await createInterview(c, req("technical", "ml"));
    finalizeStaleSessions(c.id);
    A.eq(interviewRow(fresh.id).status, "active", "a session within its time stays active");
  }, { timeoutMs: 30_000 });

  test("finalizeStaleSessions: idle practice → completed when answered, abandoned when not", async () => {
    const a = await newUser("frontend");
    const worked = await createInterview(a, { mode: "practice", roleId: "frontend", practice: { difficulty: "easy", kinds: ["mcq"], topics: [] } });
    const mcq = A.some(activeItem(worked.id), "mcq");
    await submitItem(a.id, worked.id, { itemId: mcq.id, response: goodOfflineResponse(mcq)! });
    await nextItem(a.id, worked.id);
    ageInterview(worked.id, 3 * 60 * 60_000);
    finalizeStaleSessions(a.id);
    A.eq(interviewRow(worked.id).status, "completed", "idle practice with answers → completed");
    await A.eventually(() => getStoredReport(worked.id) !== null, "practice report built", 10_000);
    A.some(getStoredReport(worked.id)?.practice, "practice section in the report");

    const b = await newUser("frontend");
    const idle = await createInterview(b, { mode: "practice", roleId: "frontend", practice: { difficulty: "easy", kinds: ["mcq"], topics: [] } });
    ageInterview(idle.id, 3 * 60 * 60_000);
    await getInterviewState(b.id, idle.id); // opening it finalizes too
    A.eq(interviewRow(idle.id).status, "abandoned", "idle practice with nothing answered → abandoned");
  }, { timeoutMs: 30_000 });

  test("finish grades a spoken last answer (behavioral: 5th answer spoken, then End)", () =>
    pendingFix(FX1_1, fx11Landed, async () => {
      const user = await newUser("ml");
      const { id } = await createInterview(user, req("behavioral", "ml"));
      beginInterview(user.id, id);
      const total = readEngineState(interviewRow(id)).slots.length;
      A.eq(total, 5, "behavioral plan");
      for (;;) {
        const it = A.some(activeItem(id), "active question");
        addTurn(id, it.id, "candidate", STAR); // answered out loud — the room never submits spoken answers
        if (it.seq >= total) break;
        A.eq((await nextItem(user.id, id, { itemId: it.id })).done, false, `question ${it.seq + 1} served`);
      }
      const report = await finishInterview(id); // = POST /finish: settle the current item, complete, build
      const rows = itemRows(id);
      A.eq(rows.length, total, "all five questions served");
      for (const r of rows) {
        A.eq(r.status, "submitted", `#${r.seq} submitted`);
        A.some(r.evaluation, `#${r.seq} evaluated`);
        A.ok((r.score ?? 0) > 0, `#${r.seq} scored (${r.score})`);
      }
      const last = A.some(report.items.at(-1), "report item #5");
      A.eq(last.status, "submitted", "the report counts the last answer");
      A.ok((last.score ?? 0) > 0, `the last answer has a score in the report (${last.score})`);
    }));

  test("an expired session grades its spoken last answer before the report (finalizeStaleSessions)", () =>
    pendingFix(FX1_1, fx11Landed, async () => {
      const user = await newUser("frontend");
      const { id } = await createInterview(user, req("behavioral", "frontend"));
      beginInterview(user.id, id);
      const first = A.some(activeItem(id), "first question");
      addTurn(id, first.id, "candidate", STAR);
      await nextItem(user.id, id, { itemId: first.id });
      const second = A.some(activeItem(id), "second question");
      addTurn(id, second.id, "candidate", STAR); // spoken, then the tab was closed
      ageInterview(id, (interviewRow(id).durationMin + 10) * 60_000);
      finalizeStaleSessions(user.id);
      A.eq(interviewRow(id).status, "completed", "completed right away");
      await A.eventually(() => itemRows(id).every((i) => i.status !== "active"), "items settled in the background", 10_000);
      const row = itemRows(id).find((i) => i.id === second.id)!;
      A.eq(row.status, "submitted", "the spoken answer on the current question is graded, not skipped");
      A.ok((row.score ?? 0) > 0, `and scored (${row.score})`);
      await A.eventually(() => getStoredReport(id) !== null, "report built after settling", 10_000);
      A.eq(getStoredReport(id)!.items.find((i) => i.itemId === second.id)?.status, "submitted", "the report includes it");
    }), { timeoutMs: 30_000 });

  test("time's up: submit / run / next past the clock → 409 and the session completes", () =>
    pendingFix(FX1_10, fx110Landed, async () => {
      const user = await newUser("ml");
      /** a begun 45-min technical, 45 s past its clock (beyond the 30 s grace) — optionally on its coding question */
      const expired = async (onCoding = false): Promise<string> => {
        const { id } = await createInterview(user, req("technical", "ml", { durationMin: 45 }));
        beginInterview(user.id, id);
        if (onCoding) await skipCurrent(user.id, id);
        ageInterview(id, 45 * 60_000 + 45_000);
        return id;
      };
      const a = await expired();
      const warm = A.some(activeItem(a), "warm-up");
      const err = await A.rejectsStatus(() => submitItem(user.id, a, { itemId: warm.id, response: goodOfflineResponse(warm)! }), 409, "submit past the clock");
      A.match(err.message, /time'?s up/i, "friendly message");
      A.eq(interviewRow(a).status, "completed", "submit past the clock completes the session");
      await A.eventually(() => getStoredReport(a) !== null, "report built in the background", 10_000);

      const b = await expired(true);
      const coding = A.some(activeItem(b), "coding question");
      A.eq(coding.kind, "coding", "on the coding question");
      await A.rejectsStatus(() => runCode(user.id, b, { itemId: coding.id, language: "python", code: "print(1)" }), 409, "run past the clock");
      A.eq(interviewRow(b).status, "completed", "run past the clock completes the session");

      const c = await expired();
      A.deepEq(await nextItem(user.id, c, {}), { done: true, item: null }, "next past the clock is done");
      A.eq(interviewRow(c).status, "completed", "next past the clock completes the session");
      await A.eventually(() => itemRows(c).every((i) => i.status !== "active"), "its current item is settled", 10_000);
    }), { timeoutMs: 30_000 });

  test("timed sessions withhold the question until Begin (room API view)", () =>
    pendingFix(FX1_10, fx110Landed, async () => {
      const user = await newUser("frontend");
      const { id } = await createInterview(user, req("technical", "frontend"));
      const real = A.some(activeItem(id), "first question");
      const pre = await getInterviewState(user.id, id, { withholdUntilBegin: true });
      const cur = A.some(pre.currentItem, "the current item keeps its shape");
      A.eq(cur.id, real.id, "same item");
      A.eq(cur.content.title, `Question ${cur.seq}`, "neutral title");
      A.eq(pre.items.find((i) => i.id === real.id)?.title, `Question ${cur.seq}`, "neutral title in the item list");
      A.ok(cur.content.kind === "conceptual" ? cur.content.prompt === "" : cur.content.kind === "mcq" ? cur.content.prompt === "" : cur.content.statement === "", "no question text before Begin");
      A.notIncludes(JSON.stringify(pre), real.content.title, "the real title is nowhere in the payload");
      const begun = beginInterview(user.id, id);
      A.eq(begun.currentItem?.content.title, real.content.title, "Begin returns the full question");
      const post = await getInterviewState(user.id, id, { withholdUntilBegin: true });
      A.deepEq(post.currentItem?.content, begun.currentItem?.content, "after Begin the room state has it too");

      const p = await createInterview(user, req("practice", "frontend"));
      const practiceView = await getInterviewState(user.id, p.id, { withholdUntilBegin: true });
      A.eq(practiceView.currentItem?.content.title, activeItem(p.id)?.content.title, "untimed practice is never withheld");
    }));

  test("offline behavioral grading: a STAR story scores ≥ 0.6, a vague answer stays low", () =>
    pendingFix(FX1_7, fx17Landed, async () => {
      const user = await newUser("ml");
      const { id } = await createInterview(user, req("behavioral", "ml"));
      beginInterview(user.id, id);
      const first = A.some(activeItem(id), "first STAR question");
      const good = await submitItem(user.id, id, { itemId: first.id, response: { kind: "conceptual", text: STAR } });
      A.ok(good.evaluation.kind === "conceptual", "conceptual evaluation");
      A.ok(itemRows(id)[0].score! >= 0.6, `textbook STAR answer ≥ 0.6 (got ${itemRows(id)[0].score})`);
      await nextItem(user.id, id, { itemId: first.id });
      const second = A.some(activeItem(id), "second STAR question");
      await submitItem(user.id, id, { itemId: second.id, response: { kind: "conceptual", text: VAGUE } });
      A.ok(itemRows(id)[1].score! < 0.35, `a vague answer stays low (got ${itemRows(id)[1].score})`);
    }));

  test("practice never re-serves behavioral / resume questions as reviews (bank exhausted)", () =>
    pendingFix(FX1_9, fx19Landed, async () => {
      const user = await newUser("ml");
      const skipAll = async (id: string) => {
        for (let i = 0; i < 8; i++) if ((await skipCurrent(user.id, id)).done) break;
      };
      const personal = new Set<string>();
      for (const mode of ["behavioral", "resume"] as const) {
        const { id } = await createInterview(user, req(mode, "ml"));
        await skipAll(id); // every question missed → review candidates
        await finishInterview(id);
        for (const it of itemRows(id)) personal.add(it.bankId);
      }
      // conceptual-only practice, skipped until the curated bank runs dry → the review fallback kicks in
      const { id } = await createInterview(user, { mode: "practice", roleId: "ml", practice: { difficulty: "adaptive", kinds: ["conceptual"], topics: [] } });
      for (let i = 0; i < 100; i++) if ((await skipCurrent(user.id, id)).done) break;
      const sel = readEngineState(interviewRow(id)).selections;
      A.ok(sel.length > 20, `practice served a full bank (${sel.length})`);
      A.deepEq(sel.filter((s) => s.bankId.startsWith("beh:")).map((s) => s.bankId), [], "no STAR question in practice");
      A.deepEq(sel.filter((s) => s.source === "review" && personal.has(s.bankId)).map((s) => s.bankId), [], "no behavioral / resume question served as a review");
    }), { timeoutMs: 40_000 });

  test("max 3 active sessions per user (older ones abandoned)", async () => {
    const user = await newUser("ml", false);
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push((await createInterview(user, req("technical", "ml"))).id);
      await new Promise((r) => setTimeout(r, 5)); // distinct startedAt ordering
    }
    const statuses = ids.map((id) => interviewRow(id).status);
    A.eq(statuses.filter((s) => s === "active").length, 3, `three stay active (${statuses.join(", ")})`);
    A.eq(statuses[0], "abandoned", "the oldest is abandoned");
  });
});
