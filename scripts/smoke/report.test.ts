/**
 * Report module, offline (template narrative): every mode builds a sane report, the practice section adds
 * up, and the presentation pass (presentReport) strips machinery jargon and uses the account's name — never
 * the resume's.
 */
import type { User } from "@/server/db/schema";
import { beginInterview, createInterview, nextItem, submitItem } from "@/server/engine";
import { buildReport, ensureReport, getPresentContext, getReportPageData, getStoredReport } from "@/server/report";
import { plainLanguage, presentReport } from "@/components/report/present";
import type { InterviewMode, InterviewReport, PracticeSettings, RoleId } from "@/lib/types";
import * as A from "./lib/assert";
import { defineSuite, knownBug, pendingFix, sourceHas } from "./lib/harness";
import { activeItem, createUser, finishInterview, goodOfflineResponse, itemRows, playSession } from "./lib/fixture";

const MACHINERY = /θ|\bIRT\b|item response theory|ability estimate|\bDeepgram\b|test harness|analyst note/i;
const MIXED: PracticeSettings = { difficulty: "medium", kinds: ["mcq", "conceptual"], topics: [] };
const MODES: InterviewMode[] = ["oa", "technical", "resume", "behavioral", "practice"];

const PRESENT = "src/components/report/present.ts";
const FX1_8 = "FX1.8 present.ts mangles legit text ('recursion depth 10^5' → 'depth^5'; drops 'sandboxed environment' sentences)";
// landed = the old catch-all rewrite `/\b(?:explanation )?depth(?: score)? (?:of )?\d+…/` and the "sandbox… environment"
// machinery rule are gone
const fx18Landed = () =>
  !sourceHas(PRESENT, /\\b\(\?:explanation \)\?depth\(\?: score\)\? \(\?:of \)\?\\d\+/) && !sourceHas(PRESENT, /sandbox\(\?:ed\)\? \(\?:run\|runner\|environment\)/);

function checkShape(r: InterviewReport, label: string, itemCount: number): void {
  A.inRange(r.overall, 0, 100, `${label} overall`);
  A.includes(["ready", "almost", "developing", "not_yet"], r.readiness, `${label} readiness`);
  A.inRange(r.understanding.score, 0, 100, `${label} understanding`);
  A.ok(r.dimensions.length > 0, `${label} dimensions`);
  for (const d of r.dimensions) if (d.score != null) A.inRange(d.score, 0, 100, `${label} dimension ${d.key}`);
  A.eq(r.items.length, itemCount, `${label} one report item per served item`);
  A.ok(r.abilityTrajectory.length >= 1, `${label} ability trajectory`);
  A.inRange(r.integrity.score, 0, 100, `${label} integrity score`);
  A.ok(typeof r.narrative === "string" && r.narrative.length > 20, `${label} narrative`);
  A.ok(Array.isArray(r.strengths) && Array.isArray(r.weaknesses) && Array.isArray(r.recommendations), `${label} lists`);
  A.ok(r.durationSec >= 0, `${label} duration`);
}

export default defineSuite("report", ({ test, before }) => {
  let user: User;
  const byMode = new Map<InterviewMode, string>();

  before(async () => {
    // account name differs from the resume's ("Maya Raman") on purpose
    user = (await createUser({ name: "Priya Nair", roleId: "ml", resume: true })).user;
  });

  /** One finished session per mode for `roleId` (memoized, so any test can run on its own under a filter). */
  const sessions = new Map<string, Promise<string>>();
  const sessionFor = (mode: InterviewMode, roleId: RoleId = "ml"): Promise<string> => {
    const key = `${roleId}/${mode}`;
    if (!sessions.has(key)) {
      sessions.set(
        key,
        (async () => {
          const u = roleId === "ml" ? user : (await createUser({ name: "Priya Nair", roleId, resume: true })).user;
          return playSession(u, { mode, roleId, ...(mode === "practice" ? { practice: MIXED } : {}) }, { answers: 3, proctor: mode === "oa" });
        })(),
      );
    }
    return sessions.get(key)!;
  };

  test("a report builds for every mode × role", async () => {
    const roles: RoleId[] = ["ml", "frontend"];
    for (const roleId of roles) {
      for (const mode of MODES) {
        const id = await sessionFor(mode, roleId);
        const r = A.some(getStoredReport(id), `${roleId}/${mode} stored report`);
        checkShape(r, `${roleId}/${mode}`, itemRows(id).length);
        A.eq(r.mode, mode, `${roleId}/${mode} mode`);
        A.eq(r.roleId, roleId, `${roleId}/${mode} roleId`);
        A.eq(Boolean(r.practice), mode === "practice", `${roleId}/${mode} practice section only in practice`);
        if (roleId === "ml") byMode.set(mode, id);
      }
    }
    const oa = getStoredReport(await sessionFor("oa"))!;
    A.ok(oa.integrity.events.some((e) => e.type === "tab_hidden" && e.count === 2), "proctor events counted");
    A.ok(oa.integrity.score < 100, "integrity reflects the events");
    const withVoice = getStoredReport(await sessionFor("resume"))!;
    A.ok(withVoice.voice.samples >= 1 && withVoice.voice.avgWpm != null, "voice metrics aggregated");
  }, { timeoutMs: 40_000 });

  test("a session with nothing answered still reports", async () => {
    const u = (await createUser({ roleId: "frontend" })).user;
    const id = await playSession(u, { mode: "technical", roleId: "frontend" }, { answers: 0 });
    const r = await buildReport(id);
    checkShape(r, "empty technical", itemRows(id).length);
    A.ok(r.items.every((i) => i.status !== "submitted" || i.score != null), "no fabricated scores");
  });

  test("practice report fields add up", async () => {
    const id = await sessionFor("practice");
    const r = A.some(getStoredReport(id), "practice report");
    const p = A.some(r.practice, "practice section");
    const answered = itemRows(id).filter((i) => i.evaluation != null);
    A.eq(p.attempted, answered.length, "attempted = answered items");
    A.ok(p.solved <= p.attempted, "solved ≤ attempted");
    A.inRange(p.accuracy, 0, 100, "accuracy");
    A.ok(p.bestStreak <= p.solved, "best streak ≤ solved");
    A.eq(p.byKind.reduce((a, k) => a + k.attempted, 0), p.attempted, "byKind sums to attempted");
    A.eq(p.byDifficulty.reduce((a, k) => a + k.attempted, 0), p.attempted, "byDifficulty sums to attempted");
    A.ok(p.byTopic.every((t) => t.solved <= t.attempted), "per-topic solved ≤ attempted");
    A.ok(p.level.label.length > 0 && p.level.note.length > 0, "level label + note");
    A.includes(["easy", "medium", "hard", "adaptive"], p.level.suggested, "suggested level");
    A.deepEq(p.settings, MIXED, "settings echoed");
    A.eq(p.hintsUsed, 0, "no hints were used");
    A.eq(p.solutionsViewed, 0, "no solutions viewed");
  });

  test("presentReport strips jargon and uses the account name", async () => {
    for (const mode of MODES) byMode.set(mode, await sessionFor(mode));
    const id = byMode.get("oa")!;
    const report = A.some(getStoredReport(id), "oa report");
    const ctx = getPresentContext(id, user.id, report.items.map((i) => i.itemId));
    A.eq(ctx.firstName, "Priya", "account first name");
    A.includes(ctx.otherNames, "Maya Raman", "resume name is a name to replace");
    const dirty: InterviewReport = {
      ...report,
      narrative:
        "Maya Raman explained hashing well. Her θ rose to 0.8 under the IRT model. Static analysis flagged no issues. The rubric scores averaged 70. She spoke at 150 wpm.",
      strengths: ["Maya explained the sliding window clearly (depth 82/100).", "The Deepgram transcript was clean."],
      weaknesses: ["Maya Raman missed two rubric points."],
      recommendations: ["Practise resume-conditioned questions."],
    };
    const shown = presentReport(dirty, ctx);
    const all = [shown.narrative, ...shown.strengths, ...shown.weaknesses, ...shown.recommendations].join(" \n ");
    A.noMatch(all, MACHINERY, "machinery sentences dropped");
    A.notIncludes(all, "Maya", "the resume's name never appears");
    A.includes(shown.narrative, "Priya explained hashing well.", "account name swapped in");
    A.includes(shown.narrative, "No code-quality issues came up", "static analysis rewritten");
    A.includes(shown.narrative, "150 words per minute", "wpm spelled out");
    A.notIncludes(all.toLowerCase(), "rubric", "rubric → key points");
    A.notIncludes(shown.strengths.join(" "), "82/100", "depth scores removed");
    A.eq(shown.strengths.length, 1, "the Deepgram sentence is dropped entirely");
    A.includes(shown.recommendations[0], "personalised", "resume-conditioned rewritten");

    for (const [mode, iid] of byMode) {
      const r = getStoredReport(iid)!;
      const view = presentReport(r, getPresentContext(iid, user.id, r.items.map((i) => i.itemId)));
      const text = [view.narrative, view.understanding.explanation, ...view.strengths, ...view.weaknesses, ...view.recommendations, ...view.dimensions.map((d) => d.detail)].join(" ");
      A.noMatch(text, MACHINERY, `${mode} report shows no machinery jargon`);
      A.notIncludes(text, "Maya", `${mode} report never uses the resume's name`);
    }
  });

  test("presentReport keeps legitimate text ('recursion depth 10^5', a sandboxed environment)", () =>
    pendingFix(FX1_8, fx18Landed, async () => {
      const legit: [string, string][] = [
        ["You handled the recursion depth 10^5 edge case with an explicit stack.", "recursion depth 10^5"],
        ["A balanced tree of depth 20 still fits comfortably in memory.", "depth 20"],
        ["You would run untrusted plugins in a sandboxed environment with seccomp filters.", "sandboxed environment"],
      ];
      for (const [text, keep] of legit) A.includes(plainLanguage(text), keep, `plainLanguage keeps ${JSON.stringify(keep)}`);
      A.notIncludes(plainLanguage("Clear explanation (depth 82/100)."), "82/100", "our own depth scores are still removed");

      const id = await sessionFor("technical");
      const report = A.some(getStoredReport(id), "technical report");
      const shown = presentReport(
        { ...report, narrative: legit.map(([t]) => t).join(" "), strengths: [legit[0][0]] },
        getPresentContext(id, user.id, report.items.map((i) => i.itemId)),
      );
      for (const [, keep] of legit) A.includes(shown.narrative, keep, `the report page keeps ${JSON.stringify(keep)}`);
      A.includes(shown.strengths[0], "recursion depth 10^5", "strengths too");
    }));

  test("ending a timed session early never scores better than skipping the rest", async () => {
    const results: Record<string, { overall: number; readiness: string; items: number }> = {};
    for (const variant of ["skip-rest", "end-early"] as const) {
      const u = (await createUser({ roleId: "ml", resume: true })).user;
      const { id } = await createInterview(u, { mode: "technical", roleId: "ml" });
      beginInterview(u.id, id);
      const warm = A.some(activeItem(id), "warm-up");
      await submitItem(u.id, id, { itemId: warm.id, response: goodOfflineResponse(warm)! });
      if (variant === "skip-rest") {
        for (let i = 0; i < 6; i++) if ((await nextItem(u.id, id, { itemId: activeItem(id)?.id })).done) break;
      }
      const r = await finishInterview(id);
      results[variant] = { overall: r.overall, readiness: r.readiness, items: itemRows(id).length };
    }
    await knownBug(
      "src/server/report/scoring.ts:515 computeReport builds its facts from the served items only (the overall blend at :695 never sees the plan) — planned questions never reached when the candidate presses End (src/server/report/index.ts:161 completeInterview) don't count, so answering the warm-up and ending a 45-min technical scores 100 / 'ready' while skipping the two coding problems scores ~20 / 'not_yet'",
      () => {
        const { "skip-rest": skipped, "end-early": ended } = results;
        A.ok(ended.overall <= skipped.overall, `end early (${ended.overall}, ${ended.items} item) ≤ skip the rest (${skipped.overall}, ${skipped.items} items)`);
        A.ok(ended.readiness !== "ready", "one warm-up answer is not 'ready'");
      },
    );
  });

  test("report page extras: MCQ key only for closed items, stable ensureReport", async () => {
    const id = await sessionFor("oa");
    const r = await ensureReport(id);
    A.eq(r.generatedAt, getStoredReport(id)!.generatedAt, "ensureReport returns the stored report");
    const { extras } = getReportPageData(id, user.id, r.items.map((i) => i.itemId));
    A.eq(Object.keys(extras).length, r.items.length, "extras for every item");
    for (const it of itemRows(id)) {
      const x = A.some(extras[it.id], `extras for ${it.id}`);
      if (it.kind === "mcq") A.ok(x.answer != null, "closed MCQ shows its key");
      if (it.kind !== "mcq") A.eq(x.answer, null, "only MCQs carry a key");
    }
  });
});
