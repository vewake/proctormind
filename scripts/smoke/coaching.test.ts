/**
 * Coaching module, offline: editor snapshots for replay (throttling + trailing write), the replay timeline,
 * communication drills (heuristic feedback + before/after comparison) and the resume coach (checklist review,
 * caching, staleness, never-invented numbers).
 */
import { and, eq as dEq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import type { User } from "@/server/db/schema";
import { createInterview } from "@/server/engine";
import { recordCodeSnapshot } from "@/server/coaching/snapshots";
import { getReplay } from "@/server/coaching/replay";
import { listAttempts, listPastAnswers, submitDrill } from "@/server/coaching/drills";
import { generateResumeCoach, getResumeCoach, guardNumbers } from "@/server/coaching/resume";
import * as A from "./lib/assert";
import { defineSuite } from "./lib/harness";
import { SAMPLE_VOICE, activeItem, createUser, itemRows, playSession } from "./lib/fixture";

const snapCount = (interviewId: string, itemId: string) =>
  db
    .select({ code: schema.codeSnapshots.code })
    .from(schema.codeSnapshots)
    .where(and(dEq(schema.codeSnapshots.interviewId, interviewId), dEq(schema.codeSnapshots.itemId, itemId)))
    .all();

/** Run `fn` with setTimeout captured (the callbacks are returned instead of scheduled). */
function withCapturedTimers(fn: () => void): (() => void)[] {
  const captured: (() => void)[] = [];
  const real = globalThis.setTimeout;
  const fake = (cb: () => void) => {
    captured.push(cb);
    const handle = { unref: () => handle, ref: () => handle, hasRef: () => false, refresh: () => handle };
    return handle;
  };
  globalThis.setTimeout = fake as unknown as typeof setTimeout;
  try {
    fn();
  } finally {
    globalThis.setTimeout = real;
  }
  return captured;
}

const PITCH =
  "Hi, I'm a final-year computer science student who builds backend services. Most recently I interned at Northwind, where I shipped an order-tracking microservice handling over a million events a day and cut duplicate records by ninety-seven percent. Before that I built CartFlow, an e-commerce backend with a Redis rate limiter. I'm looking for a backend role where I can own services end to end, which is why this team caught my eye.";

export default defineSuite("coaching", ({ test, before }) => {
  let user: User;
  let practiceId: string;
  let codingItemId: string;

  before(async () => {
    user = (await createUser({ name: "Maya Raman", roleId: "backend", resume: true })).user;
    const { id } = await createInterview(user, { mode: "practice", roleId: "backend", practice: { difficulty: "easy", kinds: ["coding"], topics: [] } });
    practiceId = id;
    codingItemId = A.some(activeItem(id), "coding item").id;
  });

  test("recordCodeSnapshot: throttled per item, trailing write keeps the last edit", () => {
    recordCodeSnapshot(practiceId, codingItemId, "python", "def solve():\n    pass\n");
    A.eq(snapCount(practiceId, codingItemId).length, 1, "first snapshot written immediately");
    recordCodeSnapshot(practiceId, codingItemId, "python", "def solve():\n    pass\n");
    A.eq(snapCount(practiceId, codingItemId).length, 1, "identical code is skipped");

    const timers = withCapturedTimers(() => {
      recordCodeSnapshot(practiceId, codingItemId, "python", "def solve():\n    return 1\n");
      recordCodeSnapshot(practiceId, codingItemId, "python", "def solve():\n    return 2\n");
    });
    A.eq(snapCount(practiceId, codingItemId).length, 1, "edits inside the 10 s window are held");
    A.eq(timers.length, 1, "one trailing write scheduled for the burst");
    timers[0]();
    const rows = snapCount(practiceId, codingItemId);
    A.eq(rows.length, 2, "trailing write lands");
    A.includes(rows.map((r) => r.code), "def solve():\n    return 2\n", "the LAST edit of the burst is kept");

    // the window has passed → the next change writes straight away
    const states = (globalThis as unknown as { __pmSnapshots: Map<string, { lastAt: number }> }).__pmSnapshots;
    A.some(states.get(`${practiceId}:${codingItemId}`), "per-item throttle state").lastAt -= 11_000;
    recordCodeSnapshot(practiceId, codingItemId, "python", "def solve():\n    return 3\n");
    A.eq(snapCount(practiceId, codingItemId).length, 3, "after 10 s the next edit is written at once");

    recordCodeSnapshot(practiceId, codingItemId, "python", "x".repeat(100_001));
    A.eq(snapCount(practiceId, codingItemId).length, 3, "oversized code is ignored");
    recordCodeSnapshot(practiceId, "it_doesNotExist", "python", "print(1)");
    A.eq(snapCount(practiceId, "it_doesNotExist").length, 0, "unknown item: nothing stored, nothing thrown");
    recordCodeSnapshot("", "", "python", "print(1)"); // never throws
  });

  test("snapshots only for active coding items", async () => {
    const u = (await createUser({ roleId: "backend" })).user;
    const { id } = await createInterview(u, { mode: "practice", roleId: "backend", practice: { difficulty: "easy", kinds: ["mcq"], topics: [] } });
    const mcq = A.some(activeItem(id), "mcq");
    recordCodeSnapshot(id, mcq.id, "python", "print('not code')");
    A.eq(snapCount(id, mcq.id).length, 0, "MCQ items never get snapshots");
  });

  test("replay timeline builds (practice with snapshots, finished OA with turns)", async () => {
    if (snapCount(practiceId, codingItemId).length === 0) recordCodeSnapshot(practiceId, codingItemId, "python", "print('replay')\n");
    const stored = snapCount(practiceId, codingItemId).length;
    const r = getReplay(user.id, practiceId);
    A.eq(r.interviewId, practiceId, "id");
    A.eq(r.hasSnapshots, true, "snapshots recorded");
    A.eq(r.showResults, true, "practice shows results live");
    A.eq(r.items.length, itemRows(practiceId).length, "one replay item per served item");
    const snapFrames = r.frames.filter((f) => f.source === "snapshot" && f.itemId === codingItemId).length;
    A.ok(snapFrames >= 1 && snapFrames <= stored, `snapshot frames on the timeline (${snapFrames} of ${stored} stored)`);
    A.ok(r.durationMs >= 0, "duration");
    for (let i = 1; i < r.frames.length; i++) A.ok(r.frames[i].t >= r.frames[i - 1].t, "frames in time order");

    const oa = await playSession(user, { mode: "oa", roleId: "backend" }, { answers: 3 });
    const r2 = getReplay(user.id, oa);
    A.eq(r2.status, "completed", "finished session");
    A.ok(r2.turns.length >= 2, "transcript turns on the timeline");
    A.eq(r2.hasSnapshots, false, "no snapshots → code from runs / drafts only");
    const other = (await createUser({ roleId: "backend" })).user;
    await A.rejectsStatus(() => getReplay(other.id, oa), 404, "someone else's replay");
  });

  test("drills: pitch feedback falls back to the heuristic", async () => {
    const a = await submitDrill(user.id, { kind: "pitch", ref: "60", transcript: PITCH, durationSec: 58, voice: SAMPLE_VOICE });
    const f = A.some(a.feedback, "feedback");
    A.eq(f.generatedBy, "template", "offline feedback is the heuristic");
    A.inRange(f.clarity, 0, 100, "clarity");
    A.inRange(f.structure, 0, 100, "structure");
    A.eq(f.targetSec, 60, "target echoed");
    A.ok(f.tips.length <= 5, "at most five tips");
    A.ok((f.parts ?? []).length > 0, "pitch beats checked");
    A.eq(listAttempts(user.id, "pitch").length, 1, "attempt stored");
    await A.rejectsStatus(() => submitDrill(user.id, { kind: "pitch", ref: "45", transcript: PITCH, durationSec: 40, voice: null }), 400, "only 60 / 90 s targets");
    await A.rejectsStatus(() => submitDrill(user.id, { kind: "pitch", ref: "60", transcript: "um okay", durationSec: 10, voice: null }), 400, "too few words");
  });

  test("drills: re-record compares with the original answer", async () => {
    const past = listPastAnswers(user.id);
    A.ok(past.length > 0, "past spoken answers are listed");
    const orig = past[0];
    const a = await submitDrill(user.id, {
      kind: "rerecord",
      ref: orig.turnId,
      transcript: `${orig.answer} To sum up, I'd pick the hash map because lookups stay constant time as the data grows.`,
      durationSec: 30,
      voice: SAMPLE_VOICE,
    });
    const cmp = A.some(a.feedback?.comparison, "before / after comparison");
    A.ok(cmp.verdict.length > 10, "verdict");
    A.inRange(cmp.before.clarity, 0, 100, "before clarity");
    A.inRange(cmp.after.clarity, 0, 100, "after clarity");
    A.eq(listPastAnswers(user.id).find((p) => p.turnId === orig.turnId)?.retakes, 1, "retake counted");
    await A.rejectsStatus(
      () => submitDrill(user.id, { kind: "rerecord", ref: "turn_nope", transcript: PITCH, durationSec: 30, voice: null }),
      404,
      "unknown answer",
    );
  });

  test("resume coach: checklist review offline, cached, goes stale", async () => {
    const before = getResumeCoach(user.id);
    A.deepEq([before.hasResume, before.review], [true, null], "nothing generated yet");
    const res = await generateResumeCoach(user.id);
    const review = A.some(res.review, "review");
    A.eq(review.generatedBy, "template", "offline review is the checklist");
    A.ok(review.bullets.length > 0, "resume lines coached");
    for (const b of review.bullets) {
      A.ok(b.original.length > 0 && b.rewrite.length > 0, "original + rewrite");
      A.eq(guardNumbers(b.original, b.rewrite), b.rewrite, "rewrites never invent numbers");
    }
    A.eq(res.stale, false, "fresh");
    A.eq(res.canUpgrade, false, "no model → no upgrade offered");
    const again = await generateResumeCoach(user.id);
    A.eq(again.createdAt, res.createdAt, "cached per resume version");
    db.update(schema.profiles).set({ resumeText: "changed resume text" }).where(dEq(schema.profiles.userId, user.id)).run();
    A.eq(getResumeCoach(user.id).stale, true, "a changed resume marks the review stale");

    const none = (await createUser({ roleId: "backend" })).user;
    A.deepEq(await generateResumeCoach(none.id), { hasResume: false, review: null, createdAt: null, stale: false, canUpgrade: false }, "no resume");
  });

  test("guardNumbers replaces figures the rewrite added", () => {
    A.eq(guardNumbers("Cut latency by 40%", "Cut p99 latency by 40% for 2M users"), "Cut p99 latency by 40% for [N]M users", "new count → [N]");
    A.eq(guardNumbers("Improved the build", "Improved build time by 35%"), "Improved build time by [X%]", "new percent → [X%]");
    A.eq(guardNumbers("Built a 3D viewer", "Built a 3D viewer in React"), "Built a 3D viewer in React", "names with digits untouched");
    A.eq(guardNumbers("Handled 1,200 req/s", "Handled 1200 requests a second"), "Handled 1200 requests a second", "same number, different formatting");
  });
});
