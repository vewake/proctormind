import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { notFound } from "@/server/http";
import { settledInBackground } from "@/server/engine";
import { rolePreset } from "@/lib/roles";
import type { InterviewReport } from "@/lib/types";
import { firstName } from "@/lib/utils";
import type { Interview, TranscriptTurnRow } from "@/server/db/schema";
import type { ReportItemExtras } from "@/components/report/types";
import { cleanProse, nameVariants, type PresentContext } from "@/components/report/present";
import { computeReport, isStaleCodeTurn, type ReportInput } from "./scoring";
import { writeNarrative } from "./narrative";
import { practiceTopicForContent, practiceTopicsBySeq, topicLabel } from "./practice";

export { computeReport, OVERALL_WEIGHTS, DIMENSION_LABELS, readinessFor } from "./scoring";
export { targetBandFor } from "./levels";
export type { ReportItemExtras } from "@/components/report/types";

/**
 * Report engine entry points.
 *
 *   buildReport(id)        → compute (+ LLM narrative) without storing
 *   ensureReport(id)       → stored report, or build + store (deduped per interview)
 *   completeInterview(row) → mark an active interview completed (active items → skipped)
 */

function loadInput(interviewId: string): ReportInput {
  const interview = db.select().from(schema.interviews).where(eq(schema.interviews.id, interviewId)).get();
  if (!interview) throw notFound("Interview not found");
  const items = db
    .select()
    .from(schema.interviewItems)
    .where(eq(schema.interviewItems.interviewId, interviewId))
    .all();
  const turns = db
    .select()
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, interviewId))
    .all()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const events = db
    .select()
    .from(schema.proctorEvents)
    .where(eq(schema.proctorEvents.interviewId, interviewId))
    .all();
  return { interview, items, turns, events };
}

/** The account's first name (what the report calls the candidate) and the resume's name (never used). */
function namesFor(userId: string): Pick<PresentContext, "firstName" | "otherNames"> {
  const user = db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId)).get();
  const profile = db
    .select({ resume: schema.profiles.resume })
    .from(schema.profiles)
    .where(eq(schema.profiles.userId, userId))
    .get();
  const account = user?.name.trim() || null;
  const others = nameVariants(profile?.resume?.name).filter((n) => !account || !nameVariants(account).includes(n));
  return { firstName: account ? firstName(account) : null, otherNames: others };
}

/** Aggregate everything about a finished interview into an `InterviewReport`. Does not store it. */
export async function buildReport(
  interviewId: string,
  opts: { useLlm?: boolean } = {},
): Promise<InterviewReport> {
  const input = loadInput(interviewId);
  const computed = computeReport(input);
  const names = namesFor(input.interview.userId);
  const prose = await writeNarrative(
    {
      mode: input.interview.mode,
      targetRole: input.interview.targetRole,
      roleLabel: rolePreset(computed.roleId).label,
      candidateName: names.firstName,
      otherNames: names.otherNames,
      computed,
      turns: input.turns,
    },
    opts,
  );
  return {
    interviewId,
    generatedAt: new Date().toISOString(),
    mode: input.interview.mode,
    targetRole: input.interview.targetRole,
    roleId: computed.roleId,
    ...(computed.practice ? { practice: computed.practice } : {}),
    durationSec: computed.durationSec,
    overall: computed.overall,
    readiness: computed.readiness,
    understanding: {
      score: computed.understanding.score,
      components: computed.understanding.components,
      explanation: computed.understanding.explanation,
    },
    dimensions: computed.dimensions,
    topics: computed.topics,
    items: computed.items,
    abilityTrajectory: computed.abilityTrajectory,
    voice: {
      samples: computed.voice.samples,
      avgWpm: computed.voice.avgWpm,
      fillerPerMin: computed.voice.fillerPerMin,
      avgConfidence: computed.voice.avgConfidence,
      avgHesitation: computed.voice.avgHesitation,
    },
    integrity: computed.integrity,
    strengths: prose.strengths,
    weaknesses: prose.weaknesses,
    recommendations: prose.recommendations,
    narrative: prose.narrative,
    highlights: prose.highlights,
  };
}

export function getStoredReport(interviewId: string): InterviewReport | null {
  const row = db.select().from(schema.reports).where(eq(schema.reports.interviewId, interviewId)).get();
  return row?.data ?? null;
}

export function saveReport(report: InterviewReport): void {
  db.insert(schema.reports)
    .values({ interviewId: report.interviewId, data: report })
    .onConflictDoUpdate({
      target: schema.reports.interviewId,
      set: { data: report, createdAt: new Date().toISOString() },
    })
    .run();
}

const globalForReports = globalThis as unknown as { __pmReportBuilds?: Map<string, Promise<InterviewReport>> };
const inflight = (globalForReports.__pmReportBuilds ??= new Map());

/** The stored report, or build + store it. Concurrent callers share one build. */
export function ensureReport(interviewId: string): Promise<InterviewReport> {
  const stored = getStoredReport(interviewId);
  if (stored) return Promise.resolve(stored);
  const pending = inflight.get(interviewId);
  if (pending) return pending;
  const job = (async () => {
    try {
      // a session completed in the background may still be grading its last spoken answer
      await settledInBackground(interviewId);
      const report = await buildReport(interviewId);
      saveReport(report);
      return report;
    } finally {
      inflight.delete(interviewId);
    }
  })();
  inflight.set(interviewId, job);
  return job;
}

/**
 * Marks an active (or abandoned) interview completed; a still-active item becomes skipped — or submitted when
 * it already has an answer (practice keeps an item open for retries after a submit). Idempotent.
 */
export function completeInterview(interview: Interview): void {
  if (interview.status === "completed") return;
  const now = new Date().toISOString();
  db.transaction((tx) => {
    const active = and(eq(schema.interviewItems.interviewId, interview.id), eq(schema.interviewItems.status, "active"));
    for (const it of tx.select().from(schema.interviewItems).where(active).all()) {
      tx.update(schema.interviewItems)
        .set(it.evaluation ? { status: "submitted", submittedAt: it.submittedAt ?? now } : { status: "skipped" })
        .where(eq(schema.interviewItems.id, it.id))
        .run();
    }
    tx.update(schema.interviews)
      .set({ status: "completed", endedAt: interview.endedAt ?? now })
      .where(eq(schema.interviews.id, interview.id))
      .run();
  });
}

// ───────────────────────────── report page extras ─────────────────────────────

const clip = (text: string, max: number) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, "")}…`;
};

/** The interviewer's follow-up question in a reply: its last sentence ending in "?". */
function questionIn(text: string): string | null {
  const qs = text.replace(/\s+/g, " ").match(/[^.!?]*\?/g);
  const q = qs?.[qs.length - 1]?.trim();
  return q && q.split(/\s+/).length >= 4 ? q : null;
}

function explanationAndFollowUp(itemId: string, turns: TranscriptTurnRow[]): { explanation: string | null; followUp: string | null } {
  const onItem = turns.filter((t) => t.itemId === itemId);
  const spoken = onItem
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.role === "candidate" && t.text.trim().split(/\s+/).length >= 6);
  if (spoken.length === 0) return { explanation: null, followUp: null };
  // most substantive explanation: analysed depth first, then length
  const best = [...spoken].sort(
    (a, b) => (b.t.analysis?.depth ?? -1) - (a.t.analysis?.depth ?? -1) || b.t.text.length - a.t.text.length,
  )[0];
  let followUp: string | null = null;
  for (let j = best.i + 1; j < onItem.length && !followUp; j++) {
    if (onItem[j].role === "interviewer") followUp = questionIn(onItem[j].text);
    else if (onItem[j].role === "candidate") break;
  }
  return { explanation: clip(best.t.text, 320), followUp: followUp ? clip(followUp, 240) : null };
}

/** Everything the report page needs besides the stored report: per-item extras + the presentation context. */
export function getReportPageData(
  interviewId: string,
  userId: string,
  itemIds: string[],
): { extras: Record<string, ReportItemExtras>; context: PresentContext } {
  const interview = db.select().from(schema.interviews).where(eq(schema.interviews.id, interviewId)).get();
  const names = namesFor(userId);
  if (!interview || itemIds.length === 0) return { extras: {}, context: { ...names } };
  const items = db
    .select()
    .from(schema.interviewItems)
    .where(and(eq(schema.interviewItems.interviewId, interviewId), inArray(schema.interviewItems.id, itemIds)))
    .all();
  const turns = db
    .select()
    .from(schema.transcriptTurns)
    .where(eq(schema.transcriptTurns.interviewId, interviewId))
    .all()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const topicBySeq = interview.mode === "practice" ? practiceTopicsBySeq(interview) : null;
  const staleItemIds: string[] = [];
  const staleTexts: string[] = [];
  const out: Record<string, ReportItemExtras> = {};
  for (const it of items) {
    const itemTurns = turns.filter((t) => t.itemId === it.id && t.role === "candidate" && t.analysis);
    const stale = itemTurns.filter((t) => isStaleCodeTurn(t, it));
    if (stale.length) {
      staleItemIds.push(it.id);
      staleTexts.push(...stale.map((t) => t.text));
    }
    const notes = [
      ...new Set(
        itemTurns
          .filter((t) => !isStaleCodeTurn(t, it))
          .map((t) => t.analysis?.notes?.trim() ?? "")
          .filter((n) => n.length > 0),
      ),
    ].slice(-3);
    const claimed = itemTurns.map((t) => t.analysis?.claimedComplexity).filter((c): c is string => Boolean(c));
    const response = it.response ?? it.draft ?? null;
    const content = it.content;
    const instance = it.instance;
    const { explanation, followUp } = explanationAndFollowUp(it.id, turns);
    const topic = topicBySeq
      ? (topicBySeq.get(it.seq) ??
        practiceTopicForContent(content.topics ?? [], content.kind === "mcq" ? content.category : null) ??
        content.topics?.[0] ??
        null)
      : null;
    out[it.id] = {
      itemId: it.id,
      prompt: content.kind === "coding" ? null : content.prompt,
      options: content.kind === "mcq" ? content.options : null,
      answer:
        content.kind === "mcq" && instance.kind === "mcq" && it.status !== "active"
          ? { index: instance.answerIndex, explanation: instance.explanation }
          : null,
      code:
        response?.kind === "coding" && response.code.trim()
          ? { language: response.language, code: response.code, isDraft: !it.response }
          : null,
      answerText: response?.kind === "conceptual" && response.text.trim() ? response.text : null,
      notes: notes.map((n) => cleanProse(n, names)),
      claimedComplexity: claimed.length ? claimed[claimed.length - 1] : null,
      generated: Boolean(it.personalization?.generated),
      explanation,
      followUp: followUp ? cleanProse(followUp, names) : null,
      topic: topic ? topicLabel(topic) : null,
    };
  }
  return { extras: out, context: { ...names, staleItemIds, staleTexts } };
}

/** Presentation context only (API consumers get the same cleaned prose as the page). */
export function getPresentContext(interviewId: string, userId: string, itemIds: string[]): PresentContext {
  return getReportPageData(interviewId, userId, itemIds).context;
}
