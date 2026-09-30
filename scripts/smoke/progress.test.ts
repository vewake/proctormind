/**
 * Progress module, offline: progress page + today's challenge / habit, and read-only share links — create,
 * open (sanitized: never email / integrity / answers), options (anonymous / hide code / hide transcript),
 * view counting, expiry, revoke, ownership and limits.
 */
import { eq as dEq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { hashToken } from "@/server/auth";
import type { User } from "@/server/db/schema";
import { getProgress, getToday } from "@/server/progress";
import { createShareLink, isShareLinkId, listShareLinks, openSharedReport, revokeShareLink } from "@/server/progress/share";
import { beginInterview, createInterview, submitItem } from "@/server/engine";
import { completeInterview, getPresentContext, getStoredReport } from "@/server/report";
import { presentReport } from "@/components/report/present";
import { MAX_ACTIVE_SHARE_LINKS, type ShareOptions } from "@/lib/progress";
import * as A from "./lib/assert";
import { defineSuite, knownBug, pendingFix, skipTest, sourceHas } from "./lib/harness";
import { activeItem, addTurn, createUser, finishInterview, goodOfflineResponse, interviewRow, itemRows, playSession } from "./lib/fixture";

const ORIGIN = "https://proctormind.test";
const OPEN: ShareOptions = { hideTranscript: false, hideCode: false, anonymous: false };
const FORBIDDEN_KEYS = ["integrity", "email", "passwordHash", "events", "answerIndex", "rubric", "referencePython", "expected", "instance", "resume", "notes"];

const tokenOf = (path: string) => path.split("/").pop()!;

const FX1_3 = "FX1.3 unbounded memory: the raw pm-tz cookie keys the formatter cache (progress/dates.ts, prep/util.ts)";
const fx13Landed = () => sourceHas("src/server/progress/dates.ts", /export function canonicalTimeZone/);
const FX2_3 = "FX2.3 anonymous share links leak resume-derived names (progress/share.ts)";
const fx23Landed = () => sourceHas("src/server/progress/share.ts", /\.projects\b|\.companies\b|\.schools\b|resumeTerms|resumeNames/);
/** Names from the sample resume: the person, a project, the employer and the school (as written there). */
const RESUME_NAMES = ["Maya", "Raman", "CartFlow", "Northwind Traders", "Westbrook Institute of Technology"];

export default defineSuite("progress", ({ test, before }) => {
  let owner: User;
  let ownerEmail: string;
  let other: User;
  let finished: string;

  before(async () => {
    const o = await createUser({ name: "Neha Kapoor", roleId: "ml", resume: true });
    owner = o.user;
    ownerEmail = o.email;
    other = (await createUser({ roleId: "ml" })).user;
    finished = await playSession(owner, { mode: "oa", roleId: "ml" }, { answers: 4, proctor: true });
    await playSession(owner, { mode: "practice", roleId: "ml", practice: { difficulty: "easy", kinds: ["mcq"], topics: [] } }, { answers: 3 });
  });

  test("progress page + today's challenge", () => {
    const p = getProgress(owner.id, { tz: "UTC", weekGoal: 5, roleId: "ml" });
    A.eq(p.roleId, "ml", "role");
    A.eq(p.today, new Date().toISOString().slice(0, 10), "today in UTC");
    A.ok(p.totals.sessions >= 2, `sessions counted (${p.totals.sessions})`);
    A.ok(p.totals.questions >= 5 && p.totals.solved <= p.totals.questions, `questions ${p.totals.questions}, solved ${p.totals.solved}`);
    A.ok(p.readiness.length >= 1, "readiness points from reports");
    A.ok(p.roles.some((r) => r.id === "ml" && r.sessions >= 2), "per-role session counts");
    const empty = getProgress(other.id, { tz: "UTC", weekGoal: 5 });
    A.eq(empty.totals.sessions, 0, "no sessions for a new user");

    const t = getToday(owner.id, { tz: "UTC", weekGoal: 5 });
    A.eq(t.challenge.date, p.today, "challenge is for today");
    A.match(t.challenge.href, /^\/interview\/new\?/, "challenge link");
    A.ok(t.challenge.kinds.length > 0, "challenge kinds");
    A.eq(t.habit.activeToday, true, "answered today → active today");
    A.ok(t.habit.currentStreak >= 1, "streak ≥ 1");
    A.eq(t.habit.days.length % 7, 0, "whole weeks in the calendar");
    const again = getToday(owner.id, { tz: "UTC", weekGoal: 5 });
    A.deepEq(again.challenge.topicId, t.challenge.topicId, "the challenge is stable within a day");
  });

  test("time-zone cookie: only canonical zone names get through", () =>
    pendingFix(FX1_3, fx13Landed, async () => {
      const dates = (await import("@/server/progress/dates")) as Record<string, unknown>;
      const canonical = dates.canonicalTimeZone as ((tz: string | undefined) => string | null) | undefined;
      A.ok(typeof canonical === "function", "progress/dates.ts exports canonicalTimeZone");
      A.eq(canonical("europe/BERLIN"), "Europe/Berlin", "case-folded to the canonical name");
      A.eq(canonical("UTC"), "UTC", "UTC");
      A.eq(canonical("America/New_York"), "America/New_York", "already canonical");
      // ICU may canonicalize to the legacy id ("Asia/Calcutta") — either way one cache key per zone
      A.eq(canonical("asia/kolkata"), canonical("Asia/Kolkata"), "spellings of one zone share a key");
      for (const bad of [undefined, "", "Mars/Olympus", "../../etc/passwd", "UTC; drop", `Europe/${"x".repeat(80)}`]) {
        A.eq(canonical(bad), null, `rejected: ${JSON.stringify(bad)}`);
      }
      const at = Date.UTC(2026, 0, 1, 20, 0); // 1 Jan 20:00 UTC = 2 Jan in Kolkata
      const { localDate } = await import("@/server/progress/dates");
      A.eq(localDate(at, canonical("asia/kolkata")!), "2026-01-02", "local day in the user's zone");
      A.eq(localDate(at, "UTC"), "2026-01-01", "UTC day");
    }));

  test("share link: create → open is sanitized, counts views", () => {
    const res = createShareLink(owner.id, { interviewId: finished, options: OPEN, expiresInDays: null }, ORIGIN);
    A.ok(res.url.startsWith(`${ORIGIN}/share/`), "absolute URL");
    const token = tokenOf(res.path);
    A.ok(isShareLinkId(res.id) && res.id === hashToken(token), "the DB stores sha256(token), not the token");
    A.eq(db.select().from(schema.shareLinks).where(dEq(schema.shareLinks.id, token)).get(), undefined, "raw token is never a row id");

    const report = A.some(getStoredReport(finished), "report");
    A.ok(report.integrity.events.length > 0, "the report itself has integrity events");
    const view = A.some(openSharedReport(token, { countView: true }), "shared view");
    A.eq(view.candidate, "Neha Kapoor", "named link shows the account name");
    A.noKeys(view, FORBIDDEN_KEYS, "shared view");
    A.notIncludes(JSON.stringify(view), ownerEmail, "email never shared");
    A.eq(view.items.length, itemRows(finished).length, "items listed");
    A.eq(view.mode, "oa", "mode");
    A.ok(view.dimensions.every((d) => d.key !== "understanding"), "understanding shown separately");
    openSharedReport(token, { countView: true });
    openSharedReport(token); // not counted
    A.eq(listShareLinks(owner.id, finished).find((l) => l.id === res.id)?.views, 2, "views counted only when asked");
  });

  test("share options: anonymous / hide transcript / hide code", () => {
    const anon = createShareLink(owner.id, { interviewId: finished, options: { hideTranscript: true, hideCode: true, anonymous: true } }, ORIGIN);
    const v = A.some(openSharedReport(tokenOf(anon.path)), "anonymous view");
    A.eq(v.candidate, "Candidate", "anonymous");
    A.eq(v.anonymous, true, "flag");
    const json = JSON.stringify(v);
    A.notIncludes(json, "Neha", "first name redacted everywhere");
    A.notIncludes(json, "Kapoor", "last name redacted everywhere");
    A.eq(v.highlights.length, 0, "transcript hidden");
    A.ok(v.items.every((i) => i.code === null), "code hidden");
  });

  test("anonymous share never shows resume-derived names (person, projects, employer, school)", async () => {
    // account name "Sam Lee", resume (sample) name "Maya Raman"; the candidate introduces themselves out loud
    const u = (await createUser({ name: "Sam Lee", roleId: "backend", resume: true })).user;
    const { id } = await createInterview(u, { mode: "resume", roleId: "backend" });
    beginInterview(u.id, id);
    const item = A.some(activeItem(id), "first resume question");
    addTurn(
      id,
      item.id,
      "candidate",
      "Hi, I'm Maya Raman from Westbrook Institute of Technology. At Northwind Traders I built CartFlow, an e-commerce backend with a Redis rate limiter, and everyone at Northwind used it.",
    );
    await submitItem(u.id, id, { itemId: item.id, response: goodOfflineResponse(item)! });
    const report = await finishInterview(id);
    if (!report.highlights.some((h) => h.text.includes("Maya"))) skipTest("the report did not quote the introduction (precondition)");

    const page = presentReport(report, getPresentContext(id, u.id, report.items.map((i) => i.itemId)));
    A.notIncludes(JSON.stringify(page.highlights), "Maya", "the report page swaps the resume name for the account name");

    const link = createShareLink(u.id, { interviewId: id, options: { hideTranscript: false, hideCode: false, anonymous: true } }, ORIGIN);
    const view = A.some(openSharedReport(tokenOf(link.path)), "anonymous view");
    const json = JSON.stringify(view);
    await pendingFix(FX2_3, fx23Landed, () => {
      for (const name of RESUME_NAMES) A.notIncludes(json.toLowerCase(), name.toLowerCase(), `anonymous link mentions ${name}`);
      A.noMatch(json, /\bSam\b|\bLee\b/, "nor the account name");
    });
    await knownBug(
      "FX2.3 residual — src/server/progress/share.ts resumeTerms() redacts organisations only as written on the resume (ORG_SUFFIX strips Inc/Ltd/… but not e.g. 'Traders'), so the everyday short form 'Northwind' of 'Northwind Traders' stays on an anonymous link",
      () => A.notIncludes(json.toLowerCase(), "northwind", "the employer's short name"),
    );
  });

  test("share link: revoke, expiry, bad tokens, ownership, limits", async () => {
    const link = createShareLink(owner.id, { interviewId: finished, options: OPEN, expiresInDays: 7 }, ORIGIN);
    const token = tokenOf(link.path);
    A.some(openSharedReport(token), "live link opens");
    await A.rejectsStatus(() => revokeShareLink(other.id, link.id), 404, "only the owner can revoke");
    revokeShareLink(owner.id, link.id);
    A.eq(openSharedReport(token), null, "revoked link is dead");
    await A.rejectsStatus(() => revokeShareLink(owner.id, link.id), 404, "revoking twice");
    A.ok(!listShareLinks(owner.id, finished).some((l) => l.id === link.id), "revoked links are not listed");

    const exp = createShareLink(owner.id, { interviewId: finished, options: OPEN, expiresInDays: 1 }, ORIGIN);
    db.update(schema.shareLinks).set({ expiresAt: new Date(Date.now() - 1000).toISOString() }).where(dEq(schema.shareLinks.id, exp.id)).run();
    A.eq(openSharedReport(tokenOf(exp.path)), null, "expired link is dead");

    A.eq(openSharedReport("not-a-token"), null, "malformed token");
    A.eq(openSharedReport("A".repeat(43)), null, "unknown token");
    await A.rejectsStatus(() => revokeShareLink(owner.id, "zz"), 404, "malformed link id");

    await A.rejectsStatus(() => createShareLink(other.id, { interviewId: finished, options: OPEN }, ORIGIN), 404, "someone else's session");
    const u = (await createUser({ roleId: "ml" })).user;
    const live = await playSession(u, { mode: "technical", roleId: "ml" }, { answers: 1, finish: false });
    await A.rejectsStatus(() => createShareLink(u.id, { interviewId: live, options: OPEN }, ORIGIN), 409, "active session");
    completeInterview(interviewRow(live)); // completed, but the report was never built
    await A.rejectsStatus(() => createShareLink(u.id, { interviewId: live, options: OPEN }, ORIGIN), 409, "no report yet");

    const active = listShareLinks(owner.id, finished).filter((l) => l.status === "active").length;
    for (let i = active; i < MAX_ACTIVE_SHARE_LINKS; i++) createShareLink(owner.id, { interviewId: finished, options: OPEN }, ORIGIN);
    await A.rejectsStatus(() => createShareLink(owner.id, { interviewId: finished, options: OPEN }, ORIGIN), 409, `at most ${MAX_ACTIVE_SHARE_LINKS} live links`);
  });
});
