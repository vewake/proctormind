import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { newId } from "@/server/auth";
import { badRequest, conflict, notFound } from "@/server/http";
import { chatJSON, llmEnabled } from "@/server/llm";
import { getProfile } from "@/server/queries";
import { createInterview, finalizeStaleSessions } from "@/server/engine";
import { withLock } from "@/server/engine/util";
import { getStoredReport } from "@/server/report";
import { PRACTICE_TOPICS, ROLE_IDS, isRoleId, matchRolePreset, rolePreset } from "@/lib/roles";
import {
  VERDICT_LABELS,
  type OnsiteDebrief,
  type OnsiteLoopView,
  type OnsiteRound,
  type OnsiteSummary,
  type RoundVerdict,
} from "@/lib/prep";
import { INTERVIEW_MODES, type InterviewMode, type InterviewReport, type RoleId } from "@/lib/types";
import type { OnsiteLoopRow, User } from "@/server/db/schema";
import { aiBudget, clip, spendAi } from "./util";

/**
 * Virtual onsite: a loop of rounds (each an ordinary interview created through the engine) ending in a
 * hiring-committee style debrief — a verdict per round, the deciding signals, and what to fix first.
 * Round state is synced from the interviews / reports on every read, so nothing in the room needs to know
 * it's part of a loop.
 */

const DOMAIN_LABEL: Partial<Record<RoleId, string>> = {
  ml: "ML depth",
  "data-scientist": "Statistics & experimentation",
  "data-engineer": "Data systems",
  devops: "Systems & operations",
  frontend: "Frontend depth",
  backend: "Backend & system design",
  fullstack: "Web systems",
  mobile: "Mobile depth",
  security: "Security depth",
  swe: "CS fundamentals",
};

/** "behavioral" becomes a real mode soon; until then the behavioral round runs as a resume deep-dive. */
function behavioralMode(): { mode: InterviewMode; real: boolean } {
  const real = "behavioral" in INTERVIEW_MODES;
  return { mode: (real ? "behavioral" : "resume") as InterviewMode, real };
}

function roundsFor(roleId: RoleId, hasResume: boolean, senior: boolean): OnsiteRound[] {
  const preset = rolePreset(roleId);
  const base = (r: Omit<OnsiteRound, "interviewId" | "status" | "score" | "verdict">): OnsiteRound => ({
    ...r,
    interviewId: null,
    status: "pending",
    score: null,
    verdict: null,
  });
  const rounds: OnsiteRound[] = [
    base({
      key: "screen",
      kind: "screen",
      label: "Phone screen",
      blurb: "One coding problem, talked through. Sets the tone for the day.",
      mode: "technical",
      durationMin: 30,
    }),
    base({
      key: "coding",
      kind: "coding",
      label: "Coding round",
      blurb: "Two problems with follow-ups on complexity, edge cases and trade-offs.",
      mode: "technical",
      durationMin: 45,
    }),
  ];
  const domainTopics = preset.practiceTopics.filter((id) =>
    PRACTICE_TOPICS.some((t) => t.id === id && t.group !== "Algorithms" && (t.kinds.includes("conceptual") || t.kinds.includes("mcq"))),
  );
  if (domainTopics.length) {
    rounds.push(
      base({
        key: "domain",
        kind: "domain",
        label: DOMAIN_LABEL[roleId] ?? "Domain depth",
        blurb: "Spoken and multiple-choice questions on your field. About 20 minutes — stop after six or so.",
        mode: "practice",
        durationMin: 0,
        practice: { difficulty: senior ? "hard" : "adaptive", kinds: ["conceptual", "mcq"], topics: domainTopics.slice(0, 5) },
      }),
    );
  }
  const beh = behavioralMode();
  if (beh.real && hasResume) {
    rounds.push(
      base({
        key: "deep-dive",
        kind: "deep-dive",
        label: "Project deep-dive",
        blurb: "Your own projects: decisions, trade-offs and what you'd change.",
        mode: "resume",
        durationMin: 25,
      }),
    );
  }
  rounds.push(
    base({
      key: "behavioral",
      kind: "behavioral",
      label: beh.real ? "Behavioral" : "Projects & behavior",
      blurb: beh.real
        ? "Stories about ownership, conflict and impact — structured, specific, measurable."
        : "Your projects and how you work: decisions, conflicts, impact.",
      mode: beh.mode,
      durationMin: beh.real ? 30 : 25,
    }),
  );
  return rounds;
}

function verdictFor(score: number): RoundVerdict {
  if (score >= 80) return "strong_hire";
  if (score >= 65) return "hire";
  if (score >= 50) return "lean_no";
  return "no_hire";
}

function ownedLoop(userId: string, id: string): OnsiteLoopRow {
  const row = db
    .select()
    .from(schema.onsiteLoops)
    .where(and(eq(schema.onsiteLoops.id, id), eq(schema.onsiteLoops.userId, userId)))
    .get();
  if (!row) throw notFound("Onsite loop not found");
  return row;
}

/** Refresh round statuses / scores from their interviews + reports; persists changes. */
function syncRounds(row: OnsiteLoopRow): OnsiteLoopRow {
  const ids = row.rounds.map((r) => r.interviewId).filter((x): x is string => Boolean(x));
  if (!ids.length) return row;
  const interviews = new Map(
    db
      .select({ id: schema.interviews.id, status: schema.interviews.status })
      .from(schema.interviews)
      .where(inArray(schema.interviews.id, ids))
      .all()
      .map((i) => [i.id, i.status]),
  );
  let changed = false;
  const rounds = row.rounds.map((r) => {
    if (!r.interviewId) return r;
    const status = interviews.get(r.interviewId);
    let next: OnsiteRound = r;
    if (!status) next = { ...r, interviewId: null, status: "pending", score: null, verdict: null };
    else if (status === "active") next = r.status === "active" ? r : { ...r, status: "active" };
    else if (status === "abandoned") next = { ...r, status: "skipped" };
    else {
      const report = getStoredReport(r.interviewId);
      const score = report ? Math.round(report.overall) : null;
      next = { ...r, status: "completed", score, verdict: score == null ? null : verdictFor(score) };
    }
    if (JSON.stringify(next) !== JSON.stringify(r)) changed = true;
    return next;
  });
  if (!changed) return row;
  db.update(schema.onsiteLoops).set({ rounds }).where(eq(schema.onsiteLoops.id, row.id)).run();
  return { ...row, rounds };
}

function toView(row: OnsiteLoopRow): OnsiteLoopView {
  const next =
    row.status === "active"
      ? (row.rounds.find((r) => r.status === "active")?.key ?? row.rounds.find((r) => r.status === "pending")?.key ?? null)
      : null;
  return {
    id: row.id,
    roleId: row.roleId,
    targetRole: row.targetRole,
    status: row.status,
    rounds: row.rounds,
    next,
    debrief: row.debrief ?? null,
    createdAt: row.createdAt,
    completedAt: row.completedAt ?? null,
  };
}

export function getLoop(userId: string, id: string): OnsiteLoopView {
  // a round whose time ran out while the candidate was away counts as finished
  finalizeStaleSessions(userId);
  return toView(syncRounds(ownedLoop(userId, id)));
}

export function listLoops(userId: string): OnsiteSummary[] {
  return db
    .select()
    .from(schema.onsiteLoops)
    .where(eq(schema.onsiteLoops.userId, userId))
    .orderBy(desc(schema.onsiteLoops.createdAt))
    .all()
    .slice(0, 20)
    .map((r) => syncRounds(r))
    .map((r) => ({
      id: r.id,
      targetRole: r.targetRole,
      status: r.status,
      done: r.rounds.filter((x) => x.status === "completed").length,
      total: r.rounds.length,
      decision: r.debrief?.decision ?? null,
      createdAt: r.createdAt,
    }));
}

/** The loop (and round) an interview belongs to, for the report banner. */
export function loopForInterview(
  userId: string,
  interviewId: string,
): { loop: OnsiteLoopView; round: OnsiteRound; index: number } | null {
  const rows = db.select().from(schema.onsiteLoops).where(eq(schema.onsiteLoops.userId, userId)).all();
  for (const r of rows) {
    const index = r.rounds.findIndex((x) => x.interviewId === interviewId);
    if (index >= 0) {
      const loop = toView(syncRounds(r));
      return { loop, round: loop.rounds[index], index };
    }
  }
  return null;
}

/** Rounds a new loop would have, per role (for the setup screen). */
export function previewRounds(userId: string): Record<RoleId, OnsiteRound[]> {
  const profile = getProfile(userId);
  const senior = profile.experienceLevel === "senior" || profile.experienceLevel === "mid";
  return Object.fromEntries(ROLE_IDS.map((id) => [id, roundsFor(id, Boolean(profile.resume), senior)])) as Record<RoleId, OnsiteRound[]>;
}

export const CreateLoopSchema = z.object({ roleId: z.string().optional() });

export function createLoop(user: User, opts: { roleId?: string }): OnsiteLoopView {
  const profile = getProfile(user.id);
  const profileRole = profile.roleId ?? matchRolePreset(profile.targetRole);
  const roleId: RoleId = isRoleId(opts.roleId) ? opts.roleId : profileRole;
  // one active loop at a time: a new one retires the previous
  db.update(schema.onsiteLoops)
    .set({ status: "abandoned" })
    .where(and(eq(schema.onsiteLoops.userId, user.id), eq(schema.onsiteLoops.status, "active")))
    .run();
  const senior = profile.experienceLevel === "senior" || profile.experienceLevel === "mid";
  const id = newId("ol_");
  db.insert(schema.onsiteLoops)
    .values({
      id,
      userId: user.id,
      roleId,
      targetRole: profileRole === roleId && profile.targetRole ? profile.targetRole : rolePreset(roleId).label,
      rounds: roundsFor(roleId, Boolean(profile.resume), senior),
    })
    .run();
  return getLoop(user.id, id);
}

/**
 * Start (or resume) a round → the interview id to open. One start at a time per loop (a double click or a second
 * tab must not create two sessions); the round is written onto the rounds as stored after the slow create.
 */
export function startRound(user: User, loopId: string, key: string): Promise<{ interviewId: string }> {
  return withLock(`onsite:${loopId}`, async () => {
    const row = syncRounds(ownedLoop(user.id, loopId));
    if (row.status !== "active") throw conflict("This onsite loop is finished — start a new one.");
    const round = row.rounds.find((r) => r.key === key);
    if (!round) throw badRequest("Unknown round");
    if (round.status === "completed") throw conflict("You've already done this round.");
    const busy = row.rounds.find((r) => r.status === "active" && r.key !== key);
    if (busy) throw conflict(`Finish "${busy.label}" first — one round at a time.`);
    if (round.status === "active" && round.interviewId) return { interviewId: round.interviewId };

    const { id } = await createInterview(user, {
      mode: round.mode,
      durationMin: round.durationMin || undefined,
      roleId: row.roleId,
      targetRole: row.targetRole,
      ...(round.practice ? { practice: round.practice } : {}),
    });
    // atomic read-modify-write: a sync / finish / new loop may have written while the interview was created
    const claimed = db.transaction((tx) => {
      const fresh = tx.select().from(schema.onsiteLoops).where(eq(schema.onsiteLoops.id, loopId)).get();
      if (!fresh || fresh.status !== "active") return false;
      const rounds = fresh.rounds.map((r) =>
        r.key === key ? { ...r, interviewId: id, status: "active" as const, score: null, verdict: null } : r,
      );
      tx.update(schema.onsiteLoops).set({ rounds }).where(eq(schema.onsiteLoops.id, loopId)).run();
      return true;
    });
    if (!claimed) {
      // the loop ended meanwhile: don't leave the new session behind
      db.update(schema.interviews)
        .set({ status: "abandoned", endedAt: new Date().toISOString() })
        .where(and(eq(schema.interviews.id, id), eq(schema.interviews.status, "active")))
        .run();
      throw conflict("This onsite loop is finished — start a new one.");
    }
    return { interviewId: id };
  });
}

// ───────────────────────────── debrief ─────────────────────────────

const DebriefSchema = z.object({
  decision: z.enum(["hire", "borderline", "no_hire"]),
  headline: z.string(),
  summary: z.string(),
  strengths: z.array(z.string()).max(4),
  risks: z.array(z.string()).max(4),
  fixFirst: z.array(z.string()).max(3),
  signals: z.array(z.object({ key: z.string(), signals: z.array(z.string()).max(3) })),
});

function templateDebrief(rounds: OnsiteRound[], reports: Map<string, InterviewReport>): OnsiteDebrief {
  const done = rounds.filter((r) => r.status === "completed" && r.score != null);
  const avg = done.length ? done.reduce((s, r) => s + (r.score ?? 0), 0) / done.length : 0;
  const noHires = done.filter((r) => r.verdict === "no_hire").length;
  const decision: OnsiteDebrief["decision"] =
    noHires === 0 && avg >= 70 ? "hire" : (noHires <= 1 && avg >= 58) || avg >= 72 ? "borderline" : "no_hire";
  const all = done.map((r) => reports.get(r.interviewId!)).filter((x): x is InterviewReport => Boolean(x));
  const strengths = [...new Set(all.flatMap((r) => r.strengths.slice(0, 1)))].slice(0, 4);
  const risks = [...new Set(all.flatMap((r) => r.weaknesses.slice(0, 1)))].slice(0, 4);
  const fixFirst = [...new Set(all.flatMap((r) => r.recommendations.slice(0, 1)))].slice(0, 3);
  const weakest = [...done].sort((a, b) => (a.score ?? 0) - (b.score ?? 0))[0];
  const headline =
    decision === "hire"
      ? "The panel would likely move you forward."
      : decision === "borderline"
        ? `Close — ${weakest ? `the ${weakest.label.toLowerCase()} decides it` : "one round decides it"}.`
        : `Not yet — ${weakest ? `start with the ${weakest.label.toLowerCase()}` : "focus on the basics first"}.`;
  return {
    decision,
    headline,
    summary: `Across ${done.length} round${done.length === 1 ? "" : "s"} you averaged ${Math.round(avg)}. ${
      noHires ? `${noHires} round${noHires === 1 ? " was" : "s were"} below the bar.` : "No round was below the bar."
    }`,
    rounds: rounds.map((r) => {
      const rep = r.interviewId ? reports.get(r.interviewId) : undefined;
      return {
        key: r.key,
        label: r.label,
        verdict: r.verdict,
        score: r.score,
        signals: rep ? [...rep.strengths.slice(0, 1), ...rep.weaknesses.slice(0, 1)] : [],
      };
    }),
    strengths,
    risks,
    fixFirst,
    generatedBy: "template",
    createdAt: new Date().toISOString(),
  };
}

async function writeDebrief(userId: string, row: OnsiteLoopRow): Promise<OnsiteDebrief> {
  const reports = new Map<string, InterviewReport>();
  for (const r of row.rounds) {
    if (r.interviewId && r.status === "completed") {
      const rep = getStoredReport(r.interviewId);
      if (rep) reports.set(r.interviewId, rep);
    }
  }
  const base = templateDebrief(row.rounds, reports);
  if (!llmEnabled()) return base;
  spendAi(userId, "debrief", { burst: 3, everyMs: 60_000 });
  if (!aiBudget(userId)) return base;
  try {
    const name = getProfile(userId);
    const lines = row.rounds.map((r) => {
      const rep = r.interviewId ? reports.get(r.interviewId) : undefined;
      if (r.status !== "completed" || !rep) return `- ${r.key} (${r.label}): not taken`;
      return `- ${r.key} (${r.label}): score ${r.score}, ${r.verdict ? VERDICT_LABELS[r.verdict] : "no verdict"}. Strengths: ${rep.strengths.slice(0, 3).join("; ")}. Weaknesses: ${rep.weaknesses.slice(0, 3).join("; ")}. Coach notes: ${clip(rep.narrative, 400)}`;
    });
    const out = await chatJSON({
      name: "onsite_debrief",
      effort: "low",
      maxTokens: 1400,
      schema: DebriefSchema,
      system: [
        "You write the hiring-committee debrief for a practice onsite loop, addressed to the candidate (\"you\").",
        "Be honest and specific, like a fair bar-raiser: decide hire / borderline / no_hire from the round evidence (a single weak round can make it borderline; two weak rounds is usually no_hire).",
        "headline: one sentence. summary: 2–4 sentences on the deciding signals. strengths/risks: short phrases grounded in the rounds. fixFirst: the 1–3 highest-leverage things to practise before the real loop. signals: for each round key, 1–3 short signals.",
        "Plain language. No jargon about scoring models. Don't mention AI.",
      ].join(" "),
      prompt: `Target role: ${name.targetRole || rolePreset(row.roleId).label}\nRounds:\n${lines.join("\n")}\n\nA simple rule suggests: ${base.decision}.`,
    });
    const signals = new Map(out.signals.map((s) => [s.key, s.signals.map((x) => clip(x, 160))]));
    return {
      ...base,
      decision: out.decision,
      headline: clip(out.headline, 200) || base.headline,
      summary: clip(out.summary, 900) || base.summary,
      strengths: out.strengths.map((s) => clip(s, 160)).filter(Boolean),
      risks: out.risks.map((s) => clip(s, 160)).filter(Boolean),
      fixFirst: out.fixFirst.map((s) => clip(s, 200)).filter(Boolean),
      rounds: base.rounds.map((r) => ({ ...r, signals: signals.get(r.key)?.length ? signals.get(r.key)! : r.signals })),
      generatedBy: "ai",
    };
  } catch (err) {
    console.warn(`[prep] debrief failed: ${err instanceof Error ? err.message : String(err)}`);
    return base;
  }
}

/**
 * Finish the loop: remaining rounds are marked skipped, the debrief is written and stored. Needs at least
 * one completed round (else the loop is simply abandoned). Idempotent once completed.
 */
export async function finishLoop(userId: string, loopId: string): Promise<OnsiteLoopView> {
  const row = syncRounds(ownedLoop(userId, loopId));
  if (row.status === "completed" && row.debrief) return toView(row);
  if (row.rounds.some((r) => r.status === "active")) throw conflict("A round is still in progress — finish it first.");
  const rounds = row.rounds.map((r) => (r.status === "pending" ? { ...r, status: "skipped" as const } : r));
  if (!rounds.some((r) => r.status === "completed")) {
    db.update(schema.onsiteLoops).set({ status: "abandoned", rounds }).where(eq(schema.onsiteLoops.id, loopId)).run();
    return getLoop(userId, loopId);
  }
  const debrief = await writeDebrief(userId, { ...row, rounds });
  db.update(schema.onsiteLoops)
    .set({ status: "completed", rounds, debrief, completedAt: new Date().toISOString() })
    .where(eq(schema.onsiteLoops.id, loopId))
    .run();
  return getLoop(userId, loopId);
}
