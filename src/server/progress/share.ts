import "server-only";
import crypto from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { hashToken } from "@/server/auth";
import { conflict, notFound } from "@/server/http";
import { getOwnedInterview } from "@/server/queries";
import { matchRolePreset, rolePreset } from "@/lib/roles";
import {
  MAX_ACTIVE_SHARE_LINKS,
  type CreateShareRequest,
  type CreateShareResponse,
  type ShareLinkView,
  type ShareOptions,
  type SharedReportView,
} from "@/lib/progress";
import type { InterviewReport, Language, ResumeProfile } from "@/lib/types";
import type { ShareLinkRow } from "@/server/db/schema";

/**
 * Read-only share links for a finished report. The raw token (32 random bytes, base64url) only ever lives in
 * the URL; the row's id is sha256(token), so a database leak doesn't leak working links and lookups compare
 * hashes, not secrets. The public view is built from a whitelist of report fields: never integrity /
 * proctoring details, email, resume details, prompts, answers, tests or reference code. Anonymous links also
 * redact the owner's names (account + resume) and resume projects, companies and schools from every free-text
 * field, and give resume / behavioral questions neutral titles.
 */

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const LINK_ID_RE = /^[0-9a-f]{64}$/;
const MAX_CODE_CHARS = 20_000;
const DAY_MS = 86_400_000;

function isActive(row: Pick<ShareLinkRow, "revokedAt" | "expiresAt">, now = new Date().toISOString()): boolean {
  return !row.revokedAt && (!row.expiresAt || row.expiresAt > now);
}

function toView(row: ShareLinkRow): ShareLinkView {
  return {
    id: row.id,
    interviewId: row.interviewId,
    options: row.options,
    views: row.views,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    status: isActive(row) ? "active" : "expired",
  };
}

export function isShareLinkId(s: string): boolean {
  return LINK_ID_RE.test(s);
}

// ───────────────────────────── owner: create / list / revoke ─────────────────────────────

/** Only the owner of a completed interview with a stored report can share it; at most 10 live links each. */
export function createShareLink(userId: string, req: CreateShareRequest, origin: string): CreateShareResponse {
  const interview = getOwnedInterview(userId, req.interviewId);
  if (interview.status !== "completed") throw conflict("Only finished sessions can be shared.");
  const report = db
    .select({ id: schema.reports.interviewId })
    .from(schema.reports)
    .where(eq(schema.reports.interviewId, interview.id))
    .get();
  if (!report) throw conflict("This report isn't ready yet. Open it once, then try sharing again.");

  const now = new Date();
  const live = db
    .select()
    .from(schema.shareLinks)
    .where(and(eq(schema.shareLinks.interviewId, interview.id), isNull(schema.shareLinks.revokedAt)))
    .all()
    .filter((r) => isActive(r, now.toISOString())).length;
  if (live >= MAX_ACTIVE_SHARE_LINKS) {
    throw conflict(`You already have ${MAX_ACTIVE_SHARE_LINKS} active links for this report. Turn one off to create another.`);
  }

  const token = crypto.randomBytes(32).toString("base64url");
  const options: ShareOptions = {
    hideTranscript: req.options.hideTranscript,
    hideCode: req.options.hideCode,
    anonymous: req.options.anonymous,
  };
  const row = db
    .insert(schema.shareLinks)
    .values({
      id: hashToken(token),
      userId,
      interviewId: interview.id,
      options,
      expiresAt: req.expiresInDays ? new Date(now.getTime() + req.expiresInDays * DAY_MS).toISOString() : null,
    })
    .returning()
    .get();
  const path = `/share/${token}`;
  return { id: row.id, path, url: `${origin}${path}`, link: toView(row) };
}

/** The owner's links for one report (not the revoked ones), newest first. */
export function listShareLinks(userId: string, interviewId: string): ShareLinkView[] {
  getOwnedInterview(userId, interviewId);
  return db
    .select()
    .from(schema.shareLinks)
    .where(
      and(
        eq(schema.shareLinks.interviewId, interviewId),
        eq(schema.shareLinks.userId, userId),
        isNull(schema.shareLinks.revokedAt),
      ),
    )
    .orderBy(desc(schema.shareLinks.createdAt))
    .all()
    .map(toView);
}

/** Turns a link off for good (the row stays, marked revoked). 404 unless it's the user's own live link. */
export function revokeShareLink(userId: string, id: string): void {
  if (!isShareLinkId(id)) throw notFound("Link not found");
  const res = db
    .update(schema.shareLinks)
    .set({ revokedAt: new Date().toISOString() })
    .where(and(eq(schema.shareLinks.id, id), eq(schema.shareLinks.userId, userId), isNull(schema.shareLinks.revokedAt)))
    .run();
  if (res.changes === 0) throw notFound("Link not found");
}

// ───────────────────────────── public view ─────────────────────────────

const g = globalThis as unknown as { __pmShareBuckets?: Map<string, { tokens: number; at: number }> };
const buckets = (g.__pmShareBuckets ??= new Map());

/**
 * Light per-IP (and process-wide) limit on public share views: 30 burst, one more every 2 s per IP.
 * Local until a `shareView` rule lands in src/server/ratelimit.ts.
 */
export function allowShareView(ip: string | null): boolean {
  const now = Date.now();
  if (buckets.size > 20_000) for (const [k, b] of buckets) if (now - b.at > 3_600_000) buckets.delete(k);
  const take = (key: string, burst: number, everyMs: number) => {
    const b = buckets.get(key) ?? { tokens: burst, at: now };
    b.tokens = Math.min(burst, b.tokens + (now - b.at) / everyMs);
    b.at = now;
    buckets.set(key, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  };
  if (ip && !take(`ip:${ip}`, 30, 2_000)) return false;
  return take("global", 600, 100);
}

/**
 * The sanitized report behind a token, or null when the token is malformed, unknown, revoked or expired
 * (or the session/report is gone). Counts a view when `countView` is set.
 */
export function openSharedReport(token: string, opts: { countView?: boolean } = {}): SharedReportView | null {
  if (!TOKEN_RE.test(token)) return null;
  const link = db.select().from(schema.shareLinks).where(eq(schema.shareLinks.id, hashToken(token))).get();
  if (!link || !isActive(link)) return null;
  const interview = db.select().from(schema.interviews).where(eq(schema.interviews.id, link.interviewId)).get();
  if (!interview || interview.userId !== link.userId || interview.status !== "completed") return null;
  const report = db.select().from(schema.reports).where(eq(schema.reports.interviewId, interview.id)).get()?.data;
  if (!report) return null;
  const owner = db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, link.userId)).get();
  const resume = link.options.anonymous
    ? (db.select({ resume: schema.profiles.resume }).from(schema.profiles).where(eq(schema.profiles.userId, link.userId)).get()?.resume ?? null)
    : null;

  if (opts.countView) {
    db.update(schema.shareLinks)
      .set({ views: sql`${schema.shareLinks.views} + 1` })
      .where(eq(schema.shareLinks.id, link.id))
      .run();
  }

  const codeById = new Map<string, { language: Language; code: string }>();
  if (!link.options.hideCode) {
    const rows = db
      .select({ id: schema.interviewItems.id, status: schema.interviewItems.status, response: schema.interviewItems.response })
      .from(schema.interviewItems)
      .where(eq(schema.interviewItems.interviewId, interview.id))
      .all();
    for (const r of rows) {
      // only what was actually submitted — never drafts
      if (r.status === "submitted" && r.response?.kind === "coding" && r.response.code.trim()) {
        codeById.set(r.id, { language: r.response.language, code: r.response.code.slice(0, MAX_CODE_CHARS) });
      }
    }
  }

  return toSharedReport(report, {
    options: link.options,
    name: owner?.name ?? "Candidate",
    resume,
    roleLabel: rolePreset(report.roleId ?? interview.roleId ?? matchRolePreset(interview.targetRole)).label,
    date: interview.startedAt,
    codeById,
  });
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "Acme Labs Pvt. Ltd." → "Acme Labs": texts usually drop the legal suffix */
const ORG_SUFFIX = /[\s,]+(?:inc|llc|llp|ltd|limited|pvt|private|corp|corporation|co|company|gmbh|plc|pte)\.?$/i;

/** Name parts (≥ 2 letters) of the account name and the resume's name. */
function nameParts(names: (string | null | undefined)[]): string[] {
  return names
    .flatMap((n) => (n ?? "").split(/\s+/))
    .map((p) => p.replace(/[^\p{L}\p{N}'-]/gu, ""))
    .filter((p) => p.length >= 2);
}

/** Resume phrases (whole phrase; project names ≥ 4 characters, organisations ≥ 3) with their placeholder. */
function resumeTerms(resume: ResumeProfile | null): [string, string][] {
  if (!resume) return [];
  const org = (s: string) => {
    let core = s.trim();
    for (let prev = ""; prev !== core; ) {
      prev = core;
      core = core.replace(ORG_SUFFIX, "").trim();
    }
    return core === s.trim() ? [s] : [s, core];
  };
  const out: [string, string][] = [
    ...(resume.projects ?? []).map((p): [string, string] => [p.name, "[project]"]).filter(([t]) => t.trim().length >= 4),
    ...(resume.experience ?? []).flatMap((e) => org(e.company).map((c): [string, string] => [c, "[company]"])),
    ...(resume.education ?? []).flatMap((e) => org(e.institution).map((c): [string, string] => [c, "[school]"])),
    ...(resume.email ? [[resume.email, "[email]"] as [string, string]] : []),
  ];
  return out.map(([t, r]): [string, string] => [t.trim(), r]).filter(([t]) => t.length >= 3);
}

/**
 * Whole-word, case-insensitive redaction for anonymous links: the candidate's names (account and resume) →
 * "the candidate"; resume projects, companies, schools → "[project]" / "[company]" / "[school]". Longest first,
 * so a project called "Cart Flow API" wins over a company called "Cart Flow".
 */
function redactor(name: string, anonymous: boolean, resume: ResumeProfile | null = null): (s: string) => string {
  if (!anonymous) return (s) => s;
  const key = (t: string) => t.toLowerCase().replace(/\s+/g, " ");
  const terms = new Map<string, string>();
  for (const [t, r] of resumeTerms(resume)) if (!terms.has(key(t))) terms.set(key(t), r);
  for (const p of nameParts([name, resume?.name])) if (!terms.has(key(p))) terms.set(key(p), "the candidate");
  if (terms.size === 0) return (s) => s;
  const keys = [...terms.keys()].sort((a, b) => b.length - a.length);
  const pattern = keys.map((k) => escapeRe(k).replace(/ /g, "\\s+")).join("|");
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "giu");
  return (s) => s.replace(re, (m) => terms.get(key(m)) ?? "[redacted]");
}

/** Anonymous links: resume / behavioral questions are built from the candidate's own history — neutral titles. */
const NEUTRAL_TITLE: Partial<Record<InterviewReport["mode"], string>> = {
  resume: "Question about their experience",
  behavioral: "Behavioral question",
};

export function toSharedReport(
  report: InterviewReport,
  ctx: {
    options: ShareOptions;
    name: string;
    /** the owner's parsed resume — anonymous links redact its names */
    resume?: ResumeProfile | null;
    roleLabel: string;
    date: string;
    codeById: Map<string, { language: Language; code: string }>;
  },
): SharedReportView {
  const { options } = ctx;
  const clean = redactor(ctx.name, options.anonymous, ctx.resume ?? null);
  const neutralTitle = options.anonymous ? NEUTRAL_TITLE[report.mode] : undefined;
  const understanding = report.dimensions.find((d) => d.key === "understanding")?.score ?? report.understanding?.score ?? null;
  return {
    candidate: options.anonymous ? "Candidate" : ctx.name,
    anonymous: options.anonymous,
    mode: report.mode,
    roleLabel: ctx.roleLabel,
    date: ctx.date,
    durationSec: report.durationSec,
    overall: report.overall,
    readiness: report.readiness,
    understanding,
    dimensions: report.dimensions
      .filter((d): d is typeof d & { score: number } => d.score != null && d.key !== "understanding")
      .map((d) => ({ key: d.key, label: d.label, score: d.score })),
    strengths: report.strengths.map(clean),
    weaknesses: report.weaknesses.map(clean),
    topics: report.topics.map((t) => ({ topic: t.topic, accuracy: t.accuracy, attempts: t.attempts })),
    practice: report.practice
      ? { attempted: report.practice.attempted, solved: report.practice.solved, accuracy: report.practice.accuracy }
      : null,
    items: report.items.map((it) => {
      const code = options.hideCode || it.kind !== "coding" ? null : (ctx.codeById.get(it.itemId) ?? null);
      return {
        seq: it.seq,
        kind: it.kind,
        title: neutralTitle ?? clean(it.title),
        difficulty: it.difficulty,
        score: it.score,
        status: it.status,
        summary: clean(it.summary),
        measuredComplexity: it.measuredComplexity,
        optimalComplexity: it.optimalComplexity,
        timeSec: it.timeSec ?? null,
        hintsUsed: it.assist?.hints.length ?? 0,
        solutionViewed: Boolean(it.assist?.solution),
        code: code ? { language: code.language, code: clean(code.code) } : null,
      };
    }),
    highlights: options.hideTranscript
      ? []
      : report.highlights
          .filter((h) => h.role !== "system")
          .map((h) => ({ speaker: h.role === "candidate" ? "candidate" : "interviewer", text: clean(h.text), note: clean(h.note) })),
    options,
  };
}
