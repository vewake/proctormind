/**
 * Wave-3 account & privacy (src/server/account) + usage meter / owner stats (src/server/usage), offline.
 * Each test skips itself when its module isn't in the tree (so the suite passes before / without wave 3).
 */
import fs from "node:fs";
import path from "node:path";
import { eq as dEq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { hashToken, newId, verifyPassword } from "@/server/auth";
import { createShareLink } from "@/server/progress/share";
import { createStory, savePlan } from "@/server/prep";
import { recordCodeSnapshot } from "@/server/coaching/snapshots";
import { generateResumeCoach } from "@/server/coaching/resume";
import { submitDrill } from "@/server/coaching/drills";
import { BUDGETS, budgetLeft, checkRule, takeBudget } from "@/server/ratelimit";
import * as A from "./lib/assert";
import { REPO_ROOT } from "./lib/env";
import { defineSuite, pendingFix, skipTest, sourceHas } from "./lib/harness";
import { activeItem, createUser, itemRows, playSession } from "./lib/fixture";

const FX2_7 = "FX2.7 admin by email is claimable — support ADMIN_USER_IDS (usage/admin.ts)";
const fx27Landed = () => sourceHas("src/server/usage/admin.ts", /ADMIN_USER_IDS/);
const FX2_6 = "FX2.6 one IP exhausting global budgets: accounts < 24 h old get half the per-user generation / voice budgets (ratelimit.ts)";
const fx26Landed = () => sourceHas("src/server/ratelimit.ts", /createdAt|accountAge|isNewAccount|young/i);

function requireModule(rel: string): void {
  if (!fs.existsSync(path.join(REPO_ROOT, rel))) skipTest(`${rel} not present`);
}

function exportText(chunks: Iterable<string>): string {
  return [...chunks].join("");
}

/** Rows anywhere in the database that still point at these users / interviews / items. */
function leftovers(userIds: string[], interviewIds: string[], itemIds: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  const tables = db
    .all<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%'`)
    .map((t) => t.name);
  for (const name of tables) {
    const cols = new Set(db.all<{ name: string }>(sql`SELECT name FROM pragma_table_info(${name})`).map((c) => c.name));
    const t = sql.identifier(name);
    const check = (col: string, ids: string[]) => {
      if (!cols.has(col) || ids.length === 0) return;
      const n = db.get<{ n: number }>(sql`SELECT count(*) AS n FROM ${t} WHERE ${sql.identifier(col)} IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)?.n ?? 0;
      if (n > 0) out[`${name}.${col}`] = n;
    };
    check("user_id", userIds);
    check("interview_id", interviewIds);
    check("item_id", itemIds);
    if (name === "users") check("id", userIds);
    if (name === "interviews") check("id", interviewIds);
  }
  return out;
}

export default defineSuite("account", ({ test }) => {
  test("export: complete JSON, own data only, never secrets", async () => {
    requireModule("src/server/account/index.ts");
    const { EXPORT_FORMAT, EXPORT_VERSION, exportChunks, exportStream, hasAccount } = await import("@/server/account");
    const me = await createUser({ name: "Export Me", roleId: "ml", resume: true });
    const other = await createUser({ name: "Someone Else", roleId: "ml" });
    const iv = await playSession(me.user, { mode: "oa", roleId: "ml" }, { answers: 3, proctor: true });
    await playSession(other.user, { mode: "technical", roleId: "ml" }, { answers: 1 });

    const text = exportText(exportChunks(me.user.id));
    const data = JSON.parse(text) as Record<string, unknown>;
    A.eq(data.format, EXPORT_FORMAT, "format tag");
    A.eq(data.version, EXPORT_VERSION, "version");
    const interviews = data.interviews as { id: string; items: unknown[]; report: unknown }[];
    A.deepEq(interviews.map((i) => i.id), [iv], "exactly the user's own interviews");
    A.eq(interviews[0].items.length, itemRows(iv).length, "items exported");
    A.some(interviews[0].report, "report exported");
    A.noKeys(data, ["passwordHash", "password_hash", "instance", "referencePython", "rubric"], "export");
    A.notIncludes(text, other.email, "no other user's data");
    A.notIncludes(text, "scrypt$", "no password hash in any form");

    const reader = exportStream(me.user.id).getReader();
    let streamed = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      streamed += new TextDecoder().decode(value);
    }
    A.eq((JSON.parse(streamed) as { interviews: unknown[] }).interviews.length, 1, "the stream is the same valid JSON");
    A.eq(hasAccount(me.user.id), true, "hasAccount");
    A.eq(hasAccount("u_missing"), false, "unknown user");
    A.eq(exportText(exportChunks("u_missing")), "", "no export for an unknown user");
  }, { timeoutMs: 30_000 });

  test("password change + signed-in devices", async () => {
    requireModule("src/server/account/password.ts");
    const { changePassword, listSessions, revokeOtherSessions, revokeSession, sessionHandle } = await import("@/server/account");
    const me = await createUser({ roleId: "swe", password: "old-password-1" });
    const ids = ["tok-a", "tok-b", "tok-c"].map((t) => hashToken(`${t}-${me.user.id}`));
    const expires = new Date(Date.now() + 86_400_000).toISOString();
    for (const id of ids) db.insert(schema.authSessions).values({ id, userId: me.user.id, expiresAt: expires }).run();
    db.insert(schema.authSessions).values({ id: hashToken(`old-${me.user.id}`), userId: me.user.id, expiresAt: new Date(Date.now() - 1000).toISOString() }).run();

    const devices = listSessions(me.user.id, ids[0]);
    A.eq(devices.length, 3, "expired sessions are dropped");
    A.eq(devices[0].current, true, "this device first");
    A.ok(devices.every((d) => !ids.includes(d.id)), "the stored session id never leaves the server");
    A.eq(revokeSession(me.user.id, sessionHandle(ids[0]), ids[0]), false, "can't revoke the current session this way");
    A.eq(revokeSession(me.user.id, sessionHandle(ids[1]), ids[0]), true, "revoke another device");
    A.eq(revokeSession("u_other", sessionHandle(ids[2]), null), false, "can't revoke someone else's session");

    const user = db.select().from(schema.users).where(dEq(schema.users.id, me.user.id)).get()!;
    await A.rejectsStatus(() => changePassword(user, "wrong-password", "new-password-2", ids[0]), 400, "wrong current password");
    const { signedOut } = await changePassword(user, "old-password-1", "new-password-2", ids[0]);
    A.eq(signedOut, 1, "every other device signed out");
    const after = db.select().from(schema.users).where(dEq(schema.users.id, me.user.id)).get()!;
    A.ok(await verifyPassword("new-password-2", after.passwordHash), "new password works");
    A.ok(!(await verifyPassword("old-password-1", after.passwordHash)), "old password doesn't");
    A.deepEq(db.select({ id: schema.authSessions.id }).from(schema.authSessions).where(dEq(schema.authSessions.userId, me.user.id)).all().map((r) => r.id), [ids[0]], "this device stays signed in");
    A.eq(revokeOtherSessions(me.user.id, null), 1, "sign out everywhere");
  }, { timeoutMs: 30_000 });

  test("delete resume: file, text, parsed profile and cached review gone", async () => {
    requireModule("src/server/account/delete.ts");
    const { deleteResume } = await import("@/server/account");
    const me = await createUser({ roleId: "backend", resume: true });
    await generateResumeCoach(me.user.id);
    A.eq(deleteResume(me.user.id), true, "had a resume");
    const p = db.select().from(schema.profiles).where(dEq(schema.profiles.userId, me.user.id)).get()!;
    A.deepEq([p.resume, p.resumeText, p.resumeFileName], [null, null, null], "resume fields cleared");
    A.ok(p.focusAreas.length > 0, "focus areas recomputed from the role alone");
    A.eq(db.select().from(schema.resumeReviews).where(dEq(schema.resumeReviews.userId, me.user.id)).get(), undefined, "resume review deleted");
    A.eq(p.roleId, "backend", "the rest of the profile stays");
    A.eq(deleteResume(me.user.id), false, "nothing left to delete");
  });

  test("delete account: every row of the user is gone, nobody else's", async () => {
    requireModule("src/server/account/delete.ts");
    const { deleteAccount, exportChunks, hasAccount } = await import("@/server/account");
    const victim = await createUser({ name: "Delete Me", roleId: "ml", resume: true });
    const bystander = await createUser({ roleId: "ml" });
    const u = victim.user;
    const oa = await playSession(u, { mode: "oa", roleId: "ml" }, { answers: 3, proctor: true });
    const practice = await playSession(u, { mode: "practice", roleId: "ml", practice: { difficulty: "easy", kinds: ["coding"], topics: [] } }, { answers: 0, finish: false });
    recordCodeSnapshot(practice, activeItem(practice)!.id, "python", "print(1)");
    createShareLink(u.id, { interviewId: oa, options: { hideCode: false, hideTranscript: false, anonymous: false } }, "https://x.test");
    createStory(u.id, { title: "A story", competencies: ["ownership"] });
    await savePlan(u.id, { roleId: "ml", interviewDate: null, hoursPerWeek: 5 }, "UTC");
    await generateResumeCoach(u.id);
    await submitDrill(u.id, { kind: "pitch", ref: "60", transcript: "I build backend systems and love measuring what I ship every single week.", durationSec: 30, voice: null });
    const closed = itemRows(oa).find((i) => i.status !== "active")!;
    db.insert(schema.reviewMarks).values({ id: newId("rv_"), userId: u.id, itemId: closed.id, outcome: "knew" }).run();
    db.insert(schema.savedItems).values({ id: newId("sav_"), userId: u.id, interviewId: oa, itemId: closed.id }).run();
    db.insert(schema.authSessions).values({ id: hashToken(`del-${u.id}`), userId: u.id, expiresAt: new Date(Date.now() + 86_400_000).toISOString() }).run();
    const bystanderIv = await playSession(bystander.user, { mode: "technical", roleId: "ml" }, { answers: 1 });

    const interviewIds = db.select({ id: schema.interviews.id }).from(schema.interviews).where(dEq(schema.interviews.userId, u.id)).all().map((r) => r.id);
    const itemIds = interviewIds.flatMap((id) => itemRows(id).map((i) => i.id));
    const bystanderBefore = leftovers([bystander.user.id], [bystanderIv], itemRows(bystanderIv).map((i) => i.id));

    const removed = deleteAccount(u.id);
    for (const t of ["users", "profiles", "interviews", "interview_items", "reports", "share_links", "stories", "prep_plans", "drill_attempts", "resume_reviews", "code_snapshots", "saved_items", "auth_sessions"]) {
      A.ok((removed[t] ?? 0) > 0, `removed rows from ${t} (${JSON.stringify(removed)})`);
    }
    A.deepEq(leftovers([u.id], interviewIds, itemIds), {}, "no row anywhere still points at the deleted user");
    A.deepEq(leftovers([bystander.user.id], [bystanderIv], itemRows(bystanderIv).map((i) => i.id)), bystanderBefore, "other users untouched");
    A.eq(hasAccount(u.id), false, "account gone");
    A.eq(exportText(exportChunks(u.id)), "", "nothing left to export");
    A.deepEq(deleteAccount(u.id), {}, "deleting again removes nothing");
  }, { timeoutMs: 30_000 });

  test("usage meter offline: only rows that apply; sessions count down", async () => {
    requireModule("src/server/usage/index.ts");
    const { getUsage } = await import("@/server/usage");
    const me = await createUser({ roleId: "swe" });
    const before = await getUsage(me.user.id);
    A.ok(!before.rows.some((r) => ["coding", "questions", "speaking", "listening"].includes(r.kind)), "no model / voice rows offline");
    A.ok(Number.isFinite(Date.parse(before.at)), "timestamp");
    A.ok(checkRule("interviewCreate", { user: me.user.id }).ok, "a session start is counted");
    const after = await getUsage(me.user.id);
    const sessions = A.some(after.rows.find((r) => r.kind === "sessions"), "sessions row once counted");
    A.eq(sessions.left, sessions.limit - 1, "one session used");
    A.ok(sessions.resetsAt !== null, "reset time known");
  });

  test("owner access + admin stats are aggregate only", async () => {
    requireModule("src/server/usage/admin.ts");
    const { isAdminEmail } = await import("@/server/usage/admin");
    const { getAdminStats } = await import("@/server/usage/stats");
    A.eq(isAdminEmail("owner@example.test"), false, "nobody is an owner without ADMIN_EMAILS");
    process.env.ADMIN_EMAILS = " Owner@Example.test , other@example.test";
    try {
      A.eq(isAdminEmail("owner@example.test"), true, "listed, case-insensitive");
      A.eq(isAdminEmail("intruder@example.test"), false, "not listed");
    } finally {
      delete process.env.ADMIN_EMAILS;
    }
    const stats = await getAdminStats("UTC");
    A.eq(stats.system.llm, false, "offline");
    A.ok(stats.users.total >= 1, "user count");
    A.notIncludes(JSON.stringify(stats), "@example.test", "no emails in the owner dashboard");
  });

  test("owner access by account id (ADMIN_USER_IDS)", () =>
    pendingFix(FX2_7, fx27Landed, async () => {
      requireModule("src/server/usage/admin.ts");
      const mod = (await import("@/server/usage/admin")) as Record<string, unknown>;
      type Check = (u: { id: string; email: string }) => boolean;
      const check = ["isAdminUser", "isAdmin", "isOwner", "isAdminAccount"].map((n) => mod[n]).find((f): f is Check => typeof f === "function");
      A.ok(check, "an exported owner check for an account (isAdminUser / isAdmin / isOwner)");
      A.eq(check({ id: "u_owner1", email: "owner@example.test" }), false, "nobody without ADMIN_USER_IDS / ADMIN_EMAILS");
      process.env.ADMIN_USER_IDS = " u_owner1 , u_owner2 ";
      try {
        A.eq(check({ id: "u_owner1", email: "anyone@example.test" }), true, "a listed id is the owner, whatever the email");
        A.eq(check({ id: "u_intruder", email: "anyone@example.test" }), false, "an unlisted id is not");
      } finally {
        delete process.env.ADMIN_USER_IDS;
      }
    }));

  test("new accounts get half the per-user generation budget", () =>
    pendingFix(FX2_6, fx26Landed, async () => {
      const young = (await createUser({ roleId: "swe" })).user;
      const old = (await createUser({ roleId: "swe" })).user;
      const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
      db.update(schema.users).set({ createdAt: threeDaysAgo }).where(dEq(schema.users.id, old.id)).run();
      const full = BUDGETS.genCoding.user;
      A.eq(budgetLeft("genCoding", old.id), full, "an established account has the full budget");
      A.ok(budgetLeft("genCoding", young.id) <= Math.ceil(full / 2), `a brand-new account has at most half (${budgetLeft("genCoding", young.id)} of ${full})`);
      let taken = 0;
      while (taken <= full && takeBudget("genCoding", young.id)) taken++;
      A.ok(taken <= Math.ceil(full / 2), `a brand-new account can spend at most half (${taken} of ${full})`);
    }));
});
