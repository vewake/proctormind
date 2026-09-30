import "server-only";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { newId } from "@/server/auth";
import { chatStream, llmEnabled } from "@/server/llm";
import type { Interview, User } from "@/server/db/schema";
import type { AgentAction, AgentStreamEvent, AgentTrigger, AgentTurnRequest, ConfirmOffer } from "@/lib/types";
import { analyzeAndStore, type AnalysisInput } from "./analysis";
import { loadTurnContext, type TurnContext } from "./context";
import { systemRowText } from "./events";
import { decide, gatherFacts, planAdvance, rememberCode, rememberOffer, rememberSuggestion, type AdvancePlan, type TurnFacts } from "./policy";
import { buildPrompt, wordLimit } from "./prompt";
import { scriptedReply } from "./scripted";
import { MarkerStripper, MoveClaimFilter, SecretGuard, SpeechTextFilter } from "./speech-text";
import { recordCodeSnapshot } from "@/server/coaching/snapshots";

/** Abandon the LLM and use the scripted interviewer if no token arrives within this window. */
const FIRST_TOKEN_TIMEOUT_MS = 3_500;
/** …or if the whole reply stalls */
const STALL_TIMEOUT_MS = 8_000;
/** how long the room shows Mira's "skip this one?" banner (done.confirm.ttlMs) */
const CONFIRM_TTL_MS = 15_000;
/** replies that may legitimately talk about the next question (intros, wrap-ups, settings) — no move-claim check */
const TRANSITION_TRIGGERS = new Set<AgentTrigger>(["session_start", "item_started", "session_end", "settings_changed"]);
/** what Mira says instead when a reply starts reading out her INTERNAL notes (SecretGuard) */
const GUARD_LINE = "That part stays with me for now — let's keep going with your own approach.";

export const SSE_HEADERS: HeadersInit = {
  "Content-Type": "text/event-stream; charset=utf-8",
  // no-transform also stops Next's gzip from buffering the stream
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
};

export interface AgentTurnResult {
  stream: ReadableStream<Uint8Array>;
  /** resolves when the reply is fully produced and persisted (or skipped/aborted) */
  finished: Promise<{ spoke: boolean; text: string; source: "llm" | "scripted" | "none"; firstDeltaMs: number | null }>;
}

/**
 * One interviewer turn: persist the inputs (candidate utterance / event row / code draft), decide whether
 * to speak, stream the reply as SSE `AgentStreamEvent`s, persist the reply, and schedule the async
 * analysis of the candidate's utterance. DB work before the first token is a few indexed SQLite reads.
 */
export function runAgentTurn(user: User, interview: Interview, req: AgentTurnRequest, signal?: AbortSignal): AgentTurnResult {
  const t0 = Date.now();
  /** started on Flux EagerEndOfTurn; the client may withdraw it (abort) if the candidate keeps talking */
  const speculative = req.trigger === "candidate_spoke" && req.event?.speculative === true;
  /** the client's no-reply watchdog: answer immediately with the scripted interviewer */
  const fallback = req.event?.fallback === true;
  const ctx = loadTurnContext(user, interview, req);
  const facts = gatherFacts(ctx, req);
  const itemId = ctx.item?.row.id ?? null;

  // ── persist inputs
  let candidateTurnId: string | null = null;
  const utterance = (req.utterance ?? "").trim();
  // a watchdog retry repeats an utterance that may already be stored — don't store it twice
  const existing =
    fallback && utterance
      ? [...ctx.history].reverse().find((t) => t.role === "candidate" && t.text === utterance.slice(0, 5000) && ctx.now - Date.parse(t.createdAt) < 60_000)
      : undefined;
  if (existing) candidateTurnId = existing.id;
  else if (req.trigger === "candidate_spoke" && utterance) {
    candidateTurnId = newId("turn_");
    db.insert(schema.transcriptTurns)
      .values({
        id: candidateTurnId,
        interviewId: interview.id,
        itemId,
        role: "candidate",
        text: utterance.slice(0, 5000),
        trigger: "candidate_spoke",
        voice: req.voice ?? null,
      })
      .run();
  }
  const sysText = systemRowText(ctx, req, facts.run);
  if (sysText) {
    db.insert(schema.transcriptTurns)
      .values({ id: newId("turn_"), interviewId: interview.id, itemId, role: "system", text: sysText, trigger: req.trigger })
      .run();
  }
  if (req.code && ctx.item && ctx.item.row.kind === "coding" && ctx.item.row.status === "active") {
    db.update(schema.interviewItems)
      .set({ draft: { kind: "coding", language: req.code.language, code: req.code.code } })
      .where(and(eq(schema.interviewItems.id, ctx.item.row.id), eq(schema.interviewItems.status, "active")))
      .run();
    recordCodeSnapshot(interview.id, ctx.item.row.id, req.code.language, req.code.code);
  }

  if (candidateTurnId && !existing) scheduleAfter(() => analyzeAndStore(analysisInput(ctx, candidateTurnId!, utterance, req)));

  const decision = decide(ctx, req, facts);
  const plan = planAdvance(ctx, req, facts);
  // an MCQ probe ("what made you pick that?") waits for their answer before moving on
  if (plan.must && decision.speak && ctx.item?.row.kind === "mcq" && req.trigger !== "candidate_spoke") plan.must = false;
  const enc = new TextEncoder();
  const frame = (ev: AgentStreamEvent) => enc.encode(`data: ${JSON.stringify(ev)}\n\n`);

  if (!decision.speak) {
    const action: AgentAction | undefined = req.partial ? undefined : plan.end ? "end" : plan.must ? "advance" : undefined;
    log(ctx, req, `skip (${decision.reason})${action ? ` → ${action}` : ""}`);
    return {
      stream: new ReadableStream({
        start(c) {
          c.enqueue(frame(action ? { type: "skip", action } : { type: "skip" }));
          c.close();
        },
      }),
      finished: Promise.resolve({ spoke: false, text: "", source: "none", firstDeltaMs: null }),
    };
  }

  const abort = new AbortController();
  const onAbort = () => abort.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  let resolveFinished!: (v: Awaited<AgentTurnResult["finished"]>) => void;
  const finished = new Promise<Awaited<AgentTurnResult["finished"]>>((r) => (resolveFinished = r));

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const send = (ev: AgentStreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(frame(ev));
        } catch {
          open = false;
        }
      };
      const close = () => {
        if (!open) return;
        open = false;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      void (async () => {
        const filter = new SpeechTextFilter(buildMaxWords(ctx, req));
        const marker = new MarkerStripper();
        const guard = new SecretGuard(guardedNotes(ctx), GUARD_LINE);
        // "Let's move on to the next one." is held back until we know whether the room really moves on
        const claims = new MoveClaimFilter(!TRANSITION_TRIGGERS.has(req.trigger));
        let startedAt: string | null = null;
        let firstDeltaMs: number | null = null;
        let source: "llm" | "scripted" = "scripted";
        const emit = (s: string) => {
          if (!s) return;
          if (!startedAt) {
            startedAt = new Date().toISOString();
            firstDeltaMs = Date.now() - t0;
          }
          send({ type: "delta", text: s });
        };
        try {
          const forceScripted = fallback || plan.scripted || req.trigger === "settings_changed";
          source = await produceReply(
            ctx,
            req,
            facts,
            plan,
            abort.signal,
            forceScripted,
            (d) => emit(filter.push(guard.push(claims.push(marker.push(d))))),
            () => (guard.enabled = false),
          );
          emit(filter.push(guard.push(claims.push(marker.end()))));
          const found = marker.found;
          const endsWithQuestion = /\?["”')\]]?\s*$/.test(claims.full.trim());
          // a salvaged partial utterance never acts; the model's <<ADVANCE>> only counts for a finished,
          // non-question utterance and a reply that doesn't itself end with a question
          let action: AgentAction | undefined;
          if (!req.partial) {
            if (plan.end) action = "end";
            else if (plan.must) action = "advance";
            else if (plan.can && found.has("ADVANCE") && facts.complete && !endsWithQuestion && !guard.tripped) action = "advance";
          }
          emit(filter.push(guard.push(claims.end(action !== undefined))));
          emit(filter.push(guard.end()));
          if (claims.dropped && !claims.shown.trim()) emit(filter.push("Got it."));
          emit(filter.end());
          const text = filter.text.trim();
          const confirm: ConfirmOffer | undefined =
            !action && !req.partial && ctx.item && plan.confirm && (plan.confirmForced || (found.has("CONFIRM") && !guard.tripped))
              ? { id: newId("cf_"), action: plan.confirm, itemId: ctx.item.row.id, ttlMs: CONFIRM_TTL_MS }
              : undefined;
          const offerNext = !action && !confirm && !req.partial && plan.offer && found.has("OFFER_NEXT") && !guard.tripped;
          if (abort.signal.aborted) {
            if (speculative) {
              // a speculative turn (started on Flux EagerEndOfTurn) was withdrawn: leave no trace
              if (candidateTurnId) db.delete(schema.transcriptTurns).where(eq(schema.transcriptTurns.id, candidateTurnId)).run();
              log(ctx, req, "speculative turn withdrawn");
              resolveFinished({ spoke: false, text: "", source, firstDeltaMs });
              return;
            }
            persistReply(ctx, req, text, startedAt, true);
            log(ctx, req, `aborted after ${text.split(/\s+/).filter(Boolean).length} words (${source})`);
            resolveFinished({ spoke: Boolean(text), text, source, firstDeltaMs });
            return;
          }
          const turnId = persistReply(ctx, req, text, startedAt, false);
          rememberCode(ctx);
          if (offerNext && turnId) rememberOffer(ctx, turnId);
          if (facts.suggest && text) rememberSuggestion(facts.suggest.key);
          send({
            type: "done",
            turnId: turnId ?? "",
            candidateTurnId,
            text,
            ...(action ? { action } : {}),
            ...(confirm ? { confirm } : {}),
            ...(offerNext ? { offerNext: true } : {}),
          });
          const outcome = action
            ? ` → ${action} (${plan.must || plan.end ? plan.reason : "model"})`
            : confirm
              ? ` → confirm ${confirm.action} (${plan.reason})`
              : offerNext
                ? " → offered the next question"
                : "";
          log(
            ctx,
            req,
            `spoke via ${source}, first delta ${firstDeltaMs ?? "-"}ms, ${Date.now() - t0}ms total${outcome}${claims.dropped ? " (dropped a move-on claim)" : ""}${guard.tripped ? " (cut a reply that repeated internal notes)" : ""}`,
          );
          resolveFinished({ spoke: true, text, source, firstDeltaMs });
        } catch (err) {
          const partial = filter.text.trim();
          if (partial && !(speculative && abort.signal.aborted)) persistReply(ctx, req, partial, startedAt, true);
          console.error("[agent] turn failed:", err);
          send({ type: "error", message: "The interviewer could not respond. Please continue." });
          resolveFinished({ spoke: false, text: partial, source, firstDeltaMs });
        } finally {
          signal?.removeEventListener("abort", onAbort);
          close();
        }
      })();
    },
    cancel() {
      abort.abort();
    },
  });

  return { stream, finished };
}

function buildMaxWords(ctx: TurnContext, req: AgentTurnRequest): number {
  return wordLimit(ctx, req) + 12;
}

/**
 * INTERNAL notes the reply must not read out (timed sessions): the optimal approach until they submit, the
 * rubric's key points, and every hint after the next one (the next may be given as a nudge when they ask).
 * Practice sessions reveal these on request, so they're not guarded.
 */
function guardedNotes(ctx: TurnContext): string[] {
  const item = ctx.item;
  if (!ctx.timed || !item) return [];
  if (item.row.kind === "coding" && item.coding && !item.submitted) {
    return [item.coding.optimal.approach, ...item.hints.filter((h) => !h.given).slice(1).map((h) => h.text)];
  }
  if (item.row.kind === "conceptual") return item.conceptual?.rubric ?? [];
  return [];
}

/**
 * Streams reply deltas through `onDelta`. Tries the LLM (first-token timeout, stall timeout) and falls back
 * to the scripted interviewer if it's off, errors, or produces nothing before failing.
 */
async function produceReply(
  ctx: TurnContext,
  req: AgentTurnRequest,
  facts: TurnFacts,
  plan: AdvancePlan,
  signal: AbortSignal,
  forceScripted: boolean,
  onDelta: (d: string) => void,
  onScripted: () => void,
): Promise<"llm" | "scripted"> {
  if (llmEnabled() && !forceScripted) {
    let produced = 0;
    try {
      const { system, messages } = buildPrompt(ctx, req, facts, plan);
      if (process.env.AGENT_DEBUG === "1") {
        const chars = system.length + messages.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : 0), 0);
        console.log(`[agent] prompt ≈${Math.round(chars / 4)} tokens (${messages.length} messages)`);
        if (process.env.AGENT_DEBUG_PROMPT === "1") console.log(system, "\n---\n", JSON.stringify(messages, null, 1));
      }
      const llmAbort = new AbortController();
      const relay = () => llmAbort.abort();
      signal.addEventListener("abort", relay, { once: true });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const arm = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => llmAbort.abort(), ms);
      };
      try {
        arm(FIRST_TOKEN_TIMEOUT_MS);
        for await (const delta of chatStream({
          system,
          messages,
          effort: "minimal",
          maxTokens: 260,
          temperature: 0.7,
          signal: llmAbort.signal,
        })) {
          arm(STALL_TIMEOUT_MS);
          produced += delta.length;
          onDelta(delta);
        }
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", relay);
      }
      if (produced > 0 || signal.aborted) return "llm";
      console.warn("[agent] LLM returned an empty reply — using the scripted interviewer");
    } catch (err) {
      if (signal.aborted) return "llm";
      console.warn(
        `[agent] LLM ${produced > 0 ? "failed mid-reply" : "unavailable"} (${err instanceof Error ? err.message : String(err)})${produced > 0 ? "" : " — using the scripted interviewer"}`,
      );
      if (produced > 0) return "llm";
    }
  }
  onScripted();
  await streamScripted(scriptedReply(ctx, req, facts, plan), signal, onDelta);
  return "scripted";
}

/** word-chunked so the client sees the same delta stream as with the LLM */
async function streamScripted(text: string, signal: AbortSignal, onDelta: (d: string) => void): Promise<void> {
  const parts = text.match(/\S+\s*/g) ?? [];
  for (let i = 0; i < parts.length; i += 3) {
    if (signal.aborted) return;
    onDelta(parts.slice(i, i + 3).join(""));
    if (i + 3 < parts.length) await new Promise((r) => setTimeout(r, 30));
  }
}

function persistReply(
  ctx: TurnContext,
  req: AgentTurnRequest,
  text: string,
  startedAt: string | null,
  interrupted: boolean,
): string | null {
  if (!text) return null;
  const id = newId("turn_");
  db.insert(schema.transcriptTurns)
    .values({
      id,
      interviewId: ctx.interview.id,
      itemId: ctx.item?.row.id ?? null,
      role: "interviewer",
      text: interrupted ? markInterrupted(text) : text,
      trigger: req.trigger,
      // ordered by when the interviewer STARTED talking, so a barge-in utterance sorts after it
      createdAt: startedAt ?? new Date().toISOString(),
    })
    .run();
  return id;
}

/**
 * A reply the candidate barged into ends with "…" — context.ts reads that as "not fully spoken" (e.g. an
 * intro that doesn't count as introduced). One that got as far as a question or exclamation stays as is.
 */
function markInterrupted(text: string): string {
  if (/[?!…]$/.test(text)) return text;
  return `${text.replace(/\.$/, "")}…`;
}

function analysisInput(ctx: TurnContext, turnId: string, utterance: string, req: AgentTurnRequest): AnalysisInput {
  const item = ctx.item;
  const kind = item?.row.kind ?? null;
  const content = item?.row.content;
  const summary =
    content?.kind === "coding" ? content.statement : content?.kind === "conceptual" ? content.prompt : content?.kind === "mcq" ? content.prompt : null;
  const measured =
    item?.evaluation?.kind === "coding" && item.evaluation.complexity?.estimated !== "unknown"
      ? (item.evaluation.complexity?.estimated ?? null)
      : null;
  return {
    turnId,
    utterance,
    voice: req.voice ?? null,
    itemKind: kind,
    itemTitle: item?.title ?? null,
    itemSummary: summary,
    question: ctx.lastInterviewer?.text ?? null,
    code: kind === "coding" ? ctx.code : null,
    starter: content?.kind === "coding" && ctx.code ? (content.starterCode[ctx.code.language] ?? null) : null,
    optimal: item?.coding?.optimal ?? null,
    measuredComplexity: measured,
    role: { label: ctx.role.label, emphasis: ctx.role.persona.emphasis },
  };
}

/** `after()` outside a Next request scope (scripts/tests) throws — run the task detached instead. */
function scheduleAfter(task: () => Promise<void>): void {
  const run = () => task().catch((err) => console.error("[agent] background task failed:", err));
  try {
    after(run);
  } catch {
    void run();
  }
}

function log(ctx: TurnContext, req: AgentTurnRequest, msg: string): void {
  if (process.env.AGENT_QUIET === "1") return;
  console.log(`[agent] ${ctx.interview.id.slice(0, 12)} ${req.trigger}${ctx.item ? ` item#${ctx.item.index}` : ""}: ${msg}`);
}
