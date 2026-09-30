import "server-only";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { newId } from "../auth";
import { db, schema } from "../db";
import { badRequest, notFound } from "../http";
import {
  DRILL_MAX_CHARS,
  PITCH_PROMPT,
  PITCH_TARGETS,
  wordsOf,
  type DrillAttemptView,
  type DrillKind,
  type DrillSubmitRequest,
  type PastAnswer,
} from "@/lib/coaching";
import type { DrillAttemptRow } from "../db/schema";
import { pitchFeedback, rerecordFeedback } from "./feedback";

/*
 * Communication drills: stored attempts (drill_attempts) and the pool of past answers the re-record drill
 * draws from (the user's own candidate turns, with the interviewer line that prompted them).
 */

/** attempts kept per user (older ones are pruned on insert) */
const MAX_ATTEMPTS_PER_USER = 300;
/** answers shorter than this aren't worth re-recording ("yes", "can you hear me?") */
const MIN_ANSWER_WORDS = 12;
const PAST_ANSWER_LIMIT = 60;

export function toAttemptView(r: DrillAttemptRow): DrillAttemptView {
  return {
    id: r.id,
    kind: r.kind,
    ref: r.ref,
    prompt: r.prompt,
    transcript: r.transcript,
    durationSec: r.durationSec,
    voice: r.voice,
    feedback: r.feedback,
    createdAt: r.createdAt,
  };
}

export function listAttempts(userId: string, kind: DrillKind, ref?: string | null, limit = 20): DrillAttemptView[] {
  const where = ref
    ? and(eq(schema.drillAttempts.userId, userId), eq(schema.drillAttempts.kind, kind), eq(schema.drillAttempts.ref, ref))
    : and(eq(schema.drillAttempts.userId, userId), eq(schema.drillAttempts.kind, kind));
  return db
    .select()
    .from(schema.drillAttempts)
    .where(where)
    .orderBy(desc(schema.drillAttempts.createdAt))
    .limit(limit)
    .all()
    .map(toAttemptView);
}

// ───────────────────────────── past answers ─────────────────────────────

type TurnRow = typeof schema.transcriptTurns.$inferSelect;

function questionFor(turn: TurnRow, interviewerTurns: TurnRow[], itemPrompt: string | null): string {
  // the latest interviewer line before the answer, in the same interview
  let q: TurnRow | null = null;
  for (const t of interviewerTurns) {
    if (t.interviewId !== turn.interviewId) continue;
    if (t.createdAt >= turn.createdAt) break;
    q = t;
  }
  return q?.text || itemPrompt || "Tell me about your approach.";
}

function pastAnswersWhere(userId: string, turnId?: string) {
  const base = and(eq(schema.interviews.userId, userId), eq(schema.transcriptTurns.role, "candidate"));
  return turnId ? and(base, eq(schema.transcriptTurns.id, turnId)) : base;
}

function loadPastAnswers(userId: string, turnId?: string): PastAnswer[] {
  const rows = db
    .select({ turn: schema.transcriptTurns, mode: schema.interviews.mode })
    .from(schema.transcriptTurns)
    .innerJoin(schema.interviews, eq(schema.interviews.id, schema.transcriptTurns.interviewId))
    .where(pastAnswersWhere(userId, turnId))
    .orderBy(desc(schema.transcriptTurns.createdAt))
    .limit(turnId ? 1 : 400)
    .all()
    .filter((r) => wordsOf(r.turn.text).length >= MIN_ANSWER_WORDS)
    .slice(0, PAST_ANSWER_LIMIT);
  if (!rows.length) return [];

  const interviewIds = [...new Set(rows.map((r) => r.turn.interviewId))];
  const interviewer = db
    .select()
    .from(schema.transcriptTurns)
    .where(and(inArray(schema.transcriptTurns.interviewId, interviewIds), eq(schema.transcriptTurns.role, "interviewer")))
    .orderBy(schema.transcriptTurns.createdAt)
    .all();
  const itemIds = [...new Set(rows.map((r) => r.turn.itemId).filter((x): x is string => Boolean(x)))];
  const items = itemIds.length
    ? db
        .select({ id: schema.interviewItems.id, content: schema.interviewItems.content })
        .from(schema.interviewItems)
        .where(inArray(schema.interviewItems.id, itemIds))
        .all()
    : [];
  const itemById = new Map(items.map((i) => [i.id, i.content]));
  const retakes = new Map<string, number>();
  for (const a of db
    .select({ ref: schema.drillAttempts.ref })
    .from(schema.drillAttempts)
    .where(and(eq(schema.drillAttempts.userId, userId), eq(schema.drillAttempts.kind, "rerecord")))
    .all()) {
    if (a.ref) retakes.set(a.ref, (retakes.get(a.ref) ?? 0) + 1);
  }

  return rows.map(({ turn, mode }) => {
    const content = turn.itemId ? itemById.get(turn.itemId) : undefined;
    const prompt = content ? (content.kind === "coding" ? content.title : content.prompt) : null;
    return {
      turnId: turn.id,
      interviewId: turn.interviewId,
      mode,
      itemId: turn.itemId,
      itemTitle: content?.title ?? null,
      question: questionFor(turn, interviewer, prompt),
      answer: turn.text,
      voice: turn.voice,
      createdAt: turn.createdAt,
      retakes: retakes.get(turn.id) ?? 0,
    };
  });
}

/** The user's recent answers worth re-recording, newest first. */
export function listPastAnswers(userId: string): PastAnswer[] {
  return loadPastAnswers(userId);
}

/** One of the user's own answers, or 404. */
export function getPastAnswer(userId: string, turnId: string): PastAnswer {
  const a = loadPastAnswers(userId, turnId)[0];
  if (!a) throw notFound("That answer wasn't found");
  return a;
}

// ───────────────────────────── submit ─────────────────────────────

function pruneOld(userId: string): void {
  const cutoff = db
    .select({ createdAt: schema.drillAttempts.createdAt })
    .from(schema.drillAttempts)
    .where(eq(schema.drillAttempts.userId, userId))
    .orderBy(desc(schema.drillAttempts.createdAt))
    .limit(1)
    .offset(MAX_ATTEMPTS_PER_USER)
    .get();
  if (cutoff) {
    db.delete(schema.drillAttempts)
      .where(and(eq(schema.drillAttempts.userId, userId), lt(schema.drillAttempts.createdAt, cutoff.createdAt)))
      .run();
  }
}

/** Score an attempt, store it, return it. */
export async function submitDrill(userId: string, req: DrillSubmitRequest): Promise<DrillAttemptView> {
  const transcript = req.transcript.replace(/\s+/g, " ").trim().slice(0, DRILL_MAX_CHARS);
  if (wordsOf(transcript).length < 3) throw badRequest("We didn't catch enough words. Try recording again a little closer to the mic.");
  const take = { transcript, durationSec: req.durationSec, voice: req.voice };

  let prompt: string;
  let feedback;
  if (req.kind === "pitch") {
    const target = Number(req.ref);
    if (!PITCH_TARGETS.includes(target as (typeof PITCH_TARGETS)[number])) throw badRequest("Pick a 60 or 90 second target");
    prompt = `${PITCH_PROMPT} (${target} seconds)`;
    feedback = await pitchFeedback(userId, take, target);
  } else {
    const past = getPastAnswer(userId, req.ref);
    prompt = past.question;
    const origDuration = past.voice?.durationSec ?? Math.max(3, wordsOf(past.answer).length / 2.5);
    feedback = await rerecordFeedback(
      userId,
      past.question,
      { transcript: past.answer, durationSec: origDuration, voice: past.voice },
      take,
    );
  }

  const row = {
    id: newId("drill_"),
    userId,
    kind: req.kind,
    ref: req.ref,
    prompt: prompt.slice(0, 2000),
    transcript,
    durationSec: Math.round(req.durationSec * 10) / 10,
    voice: req.voice,
    feedback,
    createdAt: new Date().toISOString(),
  };
  db.insert(schema.drillAttempts).values(row).run();
  pruneOld(userId);
  return toAttemptView(row);
}
