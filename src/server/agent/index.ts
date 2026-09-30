import "server-only";
import { z } from "zod";
import type { AgentTrigger, AgentTurnRequest, ConfirmAction, Language } from "@/lib/types";

/**
 * Interviewer brain ("Mira"). Entry point: `runAgentTurn(user, interview, req, signal)` → SSE stream of
 * `AgentStreamEvent`s (used by POST /api/interviews/:id/turn). Pieces:
 *   context.ts   — loads interview/items/profile/transcript/runs + coding internals (resolveCodingProblem)
 *   policy.ts    — speak-or-skip per trigger + when to move on / ask to confirm, decided in code before any LLM call
 *                  (candidate intent from src/lib/intent.ts: skip / end always go through a yes/no confirmation)
 *   prompt.ts    — role/mode persona + compact context block + recent transcript + director note
 *   scripted.ts  — deterministic interviewer (LLM off / failing, and every confirmation line)
 *   speech-text.ts — reply sanitizer, control markers (<<ADVANCE>> <<CONFIRM>> <<OFFER_NEXT>>), move-on claim check
 *   analysis.ts  — async per-utterance analysis → transcript_turns.analysis
 */
export { runAgentTurn, SSE_HEADERS } from "./turn";
export { analyzeCandidateTurn, heuristicAnalysis, reconcilePlanTurns } from "./analysis";

const TRIGGERS = [
  "session_start",
  "item_started",
  "candidate_spoke",
  "coding_idle",
  "code_progress",
  "run_result",
  "submitted",
  "mcq_answered",
  "time_warning",
  "session_end",
  "settings_changed",
  "assist_revealed",
] as const satisfies readonly AgentTrigger[];
const CONFIRM_ACTIONS = ["skip", "end"] as const satisfies readonly ConfirmAction[];

const LANGS = ["python", "javascript", "cpp", "java"] as const satisfies readonly Language[];
const num = z.number().finite();

export const voiceMetricsSchema = z.object({
  durationSec: num,
  speechSec: num,
  wordCount: num,
  wordsPerMinute: num,
  fillerCount: num,
  pauseCount: num,
  longPauseCount: num,
  meanPauseSec: num,
  pitchMeanHz: num.nullable(),
  pitchStdHz: num.nullable(),
  confidence: num,
  hesitation: num,
});

const requestSchema = z.object({
  trigger: z.enum(TRIGGERS),
  itemId: z.string().max(100).nullish(),
  utterance: z.string().max(8000).optional(),
  voice: voiceMetricsSchema.nullish(),
  code: z.object({ language: z.enum(LANGS), code: z.string().max(200_000) }).nullish(),
  event: z.record(z.string(), z.unknown()).nullish(),
  /** the utterance replies to Mira's open "skip this one?" / "end the interview?" */
  confirming: z.object({ id: z.string().min(1).max(100), action: z.enum(CONFIRM_ACTIONS) }).nullish(),
  /** salvaged from an interrupted / timed-out turn — never acted on */
  partial: z.boolean().optional(),
});

export const agentTurnRequestSchema = requestSchema.transform(
  (r): AgentTurnRequest => ({
    trigger: r.trigger,
    itemId: r.itemId ?? null,
    utterance: r.utterance,
    voice: r.voice ?? undefined,
    code: r.code ? { language: r.code.language, code: r.code.code } : undefined,
    event: r.event ?? undefined,
    ...(r.confirming ? { confirming: { id: r.confirming.id, action: r.confirming.action } } : {}),
    ...(r.partial ? { partial: true } : {}),
  }),
);
