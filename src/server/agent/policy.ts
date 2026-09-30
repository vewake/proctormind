import "server-only";
import type { AgentTurnRequest, ComplexityClass, ConfirmAction } from "@/lib/types";
import {
  classifyConfirmReply,
  detectIntent,
  isEchoOf,
  isQuestion,
  looksIncomplete,
  offersHint,
  offersNextQuestion,
  type ConfirmReply,
  type Intent,
} from "@/lib/intent";
import type { TranscriptTurnRow } from "@/server/db/schema";
import { practiceSuggestion } from "@/server/engine/practice";
import { PRACTICE_DIFFICULTIES } from "@/lib/types";
import { analyzeCode, extractComplexityClaim, hash32, type CodeFacts } from "./code-facts";
import type { ItemContext, TurnContext } from "./context";
import { numberField, parseRunEvent, remainingMinutes, type RunInfo } from "./events";

/**
 * Trigger policy: decides in code — before any LLM call — whether the interviewer should speak, and
 * whether the room may move on. Silence is often the better interviewer move (MCQ streaks, repeated
 * failing runs, fresh check-ins). Moving on is never triggered by a stray "skip"/"next"/"end": skip and
 * end always go through a yes/no confirmation, Mira never leaves an unsubmitted coding problem on her
 * own, and in practice mode only the candidate moves on.
 */

export interface TurnFacts {
  run: RunInfo | null;
  hintRequested: boolean;
  claim: ComplexityClass | null;
  codeFacts: CodeFacts | null;
  firstMcqOfSection: boolean;
  firstGreenRun: boolean;
  minutesLeft: number;
  /** candidate asked us something (ends with "?" or starts like a question) */
  isQuestion: boolean;
  /** "are you a bot / real person?" */
  asksIfHuman: boolean;
  /** connection check / small talk ("hello, can you hear me?") */
  smallTalk: boolean;
  /** skip / end / done request (src/lib/intent.ts); null for partial utterances and echoes of Mira */
  intent: Intent | null;
  /** a finished thought: not trailing off ("…and", "so"), not a question, not a salvaged partial */
  complete: boolean;
  /** ≥ 5 words and not small talk — counts as an answer */
  substantive: boolean;
  /** the utterance mostly repeats Mira's last line (speaker echo) */
  echo: boolean;
  /** yes / no / other — only when it can be a reply to Mira's yes/no question */
  confirmReply: ConfirmReply | null;
  /** Mira's previous line (the last thing said) offered the next question and this is a yes */
  acceptsOffer: boolean;
  /** Mira's previous line offered a hint and this is a yes */
  acceptsHint: boolean;
  /** practice: a level change to mention once ("…you can switch to Hard in the settings") — never applied by Mira */
  suggest: { line: string; key: string } | null;
}

/** Should the room move on after this reply? (`action` in the `done` event) */
export interface AdvancePlan {
  /** policy requires it: the reply must be a brief ack + transition, no question */
  must: boolean;
  /** the model may decide (it ends its reply with <<ADVANCE>>; turn.ts double-checks) */
  can: boolean;
  /** the session should end instead */
  end: boolean;
  /** this is the last planned item — advancing means wrapping up (never in practice) */
  last: boolean;
  /** the candidate is skipping an item they haven't finished */
  skip: boolean;
  /** the current item's title (for the transition line) */
  title: string;
  reason: string;
  /** ask the candidate to confirm this before anything happens (→ done.confirm) */
  confirm: ConfirmAction | null;
  /** an explicit request: the confirmation is always attached (scripted yes/no question) */
  confirmForced: boolean;
  /** the utterance answered an open confirmation */
  confirmed: "yes" | "no" | null;
  /** Mira may offer the next question ("Ready for the next one?" + <<OFFER_NEXT>>) */
  offer: boolean;
  /** answer with the scripted interviewer — fast, deterministic confirmation lines */
  scripted: boolean;
}

export interface Decision {
  speak: boolean;
  reason: string;
}

const CS_MCQ = new Set(["dbms", "os", "networks", "oop", "dsa", "web", "ml", "statistics", "system_design", "devops"]);
/** connection checks / greetings — never count as an answer */
export const SMALL_TALK = /\b(can you hear me|do you hear me|are you there|is this working|am i audible|hello|hi mira|hey mira|you there)\b/;

/** idle / progress check-in spacing (seconds since Mira last spoke) */
const IDLE_AFTER = { interview: 90, practice: 240 };
const PROGRESS_AFTER = { interview: 150, practice: 300 };
const CONCEPTUAL_IDLE_AFTER = { interview: 18, practice: 40 };
/** practice: after this long on one coding problem, Mira offers (doesn't give) a hint */
export const PRACTICE_STUCK_SEC = 600;

export function gatherFacts(ctx: TurnContext, req: AgentTurnRequest): TurnFacts {
  const utter = (req.utterance ?? "").trim();
  const lower = utter.toLowerCase();
  const item = ctx.item;
  const run = req.trigger === "run_result" ? parseRunEvent(req.event, item) : null;
  const prev = item ? ctx.items[item.index - 2] : undefined;
  const spoke = req.trigger === "candidate_spoke" && utter.length > 0;
  const partial = req.partial === true;

  let firstGreenRun = false;
  if (run?.allPassed && item) {
    const greenBefore = item.runs.filter(
      (r) => r.kind === "run" && r.result.total > 0 && r.result.passed === r.result.total && r.result.status === "ok",
    ).length;
    const ackedBefore = item.interviewerTurns.some((t) => t.trigger === "run_result" && /pass/i.test(t.text));
    // the run that triggered this event is usually already stored → ≤ 1 green row means "first"
    firstGreenRun = greenBefore <= 1 && !ackedBefore;
  }

  const miraLine = ctx.lastInterviewer?.text ?? "";
  const echo = spoke && isEchoOf(utter, miraLine);
  // a one-word "skip" / "yes" can be a genuine reply even if Mira used that word — only longer echoes are dropped
  const echoForReply = echo && utter.split(/\s+/).length >= 2;
  const question = spoke && isQuestion(utter);
  const smallTalk = spoke && utter.split(/\s+/).length <= 12 && SMALL_TALK.test(lower);
  const words = utter.split(/\s+/).filter(Boolean).length;

  // Mira's previous line was the last thing said and it asked "ready for the next one?" / "want a hint?"
  const lastSaid = item && spoke ? lastSpokenRow(ctx) : null;
  const miraAsked = lastSaid?.role === "interviewer" && lastSaid.itemId === item?.row.id ? lastSaid : null;
  // an offer is Mira's <<OFFER_NEXT>> line; the (strict) text check only covers lines from before a restart
  const offerOpen = Boolean(
    miraAsked && (offerRemembered(ctx, miraAsked.id) || (saidBeforeRestart(miraAsked) && offersNextQuestion(miraAsked.text))),
  );
  const hintOffered = Boolean(miraAsked && offersHint(miraAsked.text));

  const replyTo: "skip" | "end" | "next" | undefined = req.confirming?.action ?? (offerOpen ? "next" : undefined);
  const confirmReply =
    spoke && !partial && !echoForReply && (req.confirming || offerOpen || hintOffered) ? classifyConfirmReply(utter, replyTo) : null;
  const acceptsOffer = offerOpen && !req.confirming && confirmReply === "yes";
  const acceptsHint = hintOffered && !offerOpen && !req.confirming && confirmReply === "yes";

  return {
    run,
    hintRequested:
      /\b(hint|nudge|stuck|clue|help me|any (?:tips?|pointers?)|point me|no idea|don'?t know (?:how|where|what)|not sure (?:how|where) to (?:start|begin))\b/.test(
        lower,
      ) || acceptsHint,
    claim: utter ? extractComplexityClaim(utter) : null,
    codeFacts: ctx.code && ctx.code.code.trim() ? analyzeCode(ctx.code.code, ctx.code.language) : null,
    firstMcqOfSection: item?.row.kind === "mcq" && (!prev || prev.kind !== "mcq"),
    firstGreenRun,
    minutesLeft: remainingMinutes(ctx, req),
    isQuestion: question,
    asksIfHuman: /\b(are you (?:a |an )?(?:real|human|person|bot|ai|robot)|is this (?:a |an )?(?:bot|ai|real person|human))\b/.test(
      lower,
    ),
    smallTalk,
    intent: spoke && !partial && !echo ? detectIntent(utter) : null,
    complete: !spoke || (!partial && !question && !looksIncomplete(utter)),
    substantive: spoke && words >= 5 && !smallTalk,
    echo,
    confirmReply,
    acceptsOffer,
    acceptsHint,
    suggest: req.trigger === "submitted" || req.trigger === "mcq_answered" ? levelSuggestion(ctx) : null,
  };
}

/**
 * Practice at a fixed level: three solved in a row at the top of the band → mention stepping up; three misses
 * → mention easing off (engine's practiceSuggestion). Said once per suggestion — Mira only points at the
 * settings, the candidate changes them.
 */
function levelSuggestion(ctx: TurnContext): TurnFacts["suggest"] {
  if (!ctx.practice) return null;
  let s: ReturnType<typeof practiceSuggestion> = null;
  try {
    s = practiceSuggestion(ctx.interview, ctx.items);
  } catch {
    return null;
  }
  if (!s) return null;
  const label = PRACTICE_DIFFICULTIES[s.to]?.label ?? s.to;
  const key = `${ctx.interview.id}:${ctx.practice.difficulty}:${s.direction}:${s.to}`;
  if (mem.suggested.has(key)) return null;
  // also said already if one of her lines since the last settings change points at that level
  for (let i = ctx.history.length - 1; i >= 0; i--) {
    const t = ctx.history[i];
    if (t.trigger === "settings_changed") break;
    if (t.role === "interviewer" && t.text.includes(label) && /setting/i.test(t.text)) return null;
  }
  const line =
    s.direction === "up"
      ? `That's three solved in a row — if you want more of a challenge, you can switch to ${label} in the settings.`
      : `These have been tough — switching to ${label} in the settings for a bit might help.`;
  return { line, key };
}

/** the level suggestion went out */
export function rememberSuggestion(key: string): void {
  mem.suggested.add(key);
  if (mem.suggested.size > 2000) mem.suggested.delete(mem.suggested.values().next().value as string);
}

/** the latest candidate / interviewer row (system rows skipped), before this turn's inserts */
export function lastSpokenRow(ctx: TurnContext): TranscriptTurnRow | null {
  for (let i = ctx.history.length - 1; i >= 0; i--) if (ctx.history[i].role !== "system") return ctx.history[i];
  return null;
}

/** replies Mira gave to the candidate on this item (optionally only after `since`) — one per exchange */
export function exchanges(item: ItemContext, since?: string | null): number {
  return item.interviewerTurns.filter((t) => t.trigger === "candidate_spoke" && (!since || t.createdAt > since)).length;
}

/** stored candidate answers of ≥ 5 words on this item */
export function substantiveAnswers(item: ItemContext): number {
  return item.candidateTurns.filter((t) => t.text.trim().split(/\s+/).length >= 5 && !SMALL_TALK.test(t.text.toLowerCase())).length;
}

/** nothing is lost by moving on: evaluated (practice: even if still open), or a conceptual question answered out loud */
function itemFinished(item: ItemContext, f: TurnFacts): boolean {
  if (item.submitted) return true;
  return item.row.kind === "conceptual" && substantiveAnswers(item) + (f.substantive ? 1 : 0) >= 1;
}

/**
 * When is the current question finished? Decided deterministically; with `can` the model may also move on
 * by ending its reply with <<ADVANCE>> (accepted only for a complete, non-question utterance — turn.ts).
 */
export function planAdvance(ctx: TurnContext, req: AgentTurnRequest, f: TurnFacts): AdvancePlan {
  const item = ctx.item;
  const practice = ctx.practice != null;
  const last = !practice && Boolean(item && item.index >= ctx.totalItems);
  const make = (p: Partial<AdvancePlan> & { reason: string }): AdvancePlan => {
    const must = p.must ?? false;
    return {
      must,
      can: (p.can ?? false) || must,
      end: p.end ?? false,
      last,
      skip: p.skip ?? false,
      title: item?.title ?? "",
      reason: p.reason,
      confirm: p.confirm ?? null,
      confirmForced: p.confirmForced ?? false,
      confirmed: p.confirmed ?? null,
      offer: p.offer ?? false,
      scripted: p.scripted ?? false,
    };
  };
  const t = req.trigger;
  if (!item || (t !== "candidate_spoke" && t !== "submitted" && t !== "mcq_answered")) return make({ reason: "n/a" });
  const spoke = t === "candidate_spoke";
  const kind = item.row.kind;
  if (spoke && req.partial) return make({ reason: "salvaged partial utterance — never acted on" });
  const finished = itemFinished(item, f);
  const intent = spoke ? f.intent : null;

  // 1. the reply to Mira's "Do you want to skip this one?" / "…end the interview here?"
  if (spoke && req.confirming && f.confirmReply) {
    if (f.confirmReply === "yes") {
      if (req.confirming.action === "end") return make({ end: true, confirmed: "yes", scripted: true, reason: "candidate confirmed ending the session" });
      return make({ must: true, skip: !finished, confirmed: "yes", scripted: true, reason: "candidate confirmed the skip" });
    }
    if (f.confirmReply === "no") return make({ confirmed: "no", scripted: true, reason: "candidate wants to keep going" });
    // "other": they said something else — a normal turn
  }

  // 2. "yes" to Mira's "Ready for the next one?"
  if (spoke && f.acceptsOffer) {
    if (!finished) return make({ confirm: last ? "end" : "skip", confirmForced: true, scripted: true, reason: "accepted a next-question offer on an unfinished item" });
    if (last) return make({ confirm: "end", confirmForced: true, scripted: true, reason: "accepted the next question, but this was the last one" });
    return make({ must: true, reason: "candidate accepted the next question" });
  }

  // 3. skip / end requests: Mira asks first — unless nothing would be lost (a finished item → next)
  if (intent?.kind === "end") {
    const explicit = intent.strength === "explicit";
    return make({ confirm: "end", confirmForced: explicit, scripted: explicit, reason: `candidate ${explicit ? "asked" : "may want"} to end the session` });
  }
  if (intent?.kind === "skip") {
    const explicit = intent.strength === "explicit";
    if (finished && !last) {
      return explicit
        ? make({ must: true, reason: "candidate asked for the next question" })
        : make({ can: !practice, offer: true, reason: "candidate may want the next question" });
    }
    return make({
      confirm: last ? "end" : "skip",
      confirmForced: explicit,
      scripted: explicit,
      reason: `candidate ${explicit ? "asked" : "may want"} to ${last ? "stop at the last question" : "skip an unfinished item"}`,
    });
  }

  // 4. practice: Mira never moves on by herself — the candidate decides (asks, taps Next, or takes her offer).
  //    Coding: offer the next one once it's solved; after a failed submit she coaches instead.
  if (practice) {
    const offer = finished && (kind !== "coding" || item.solved || intent?.kind === "done") && (!spoke || f.complete);
    return make({ offer, reason: "practice — the candidate decides when to move on" });
  }

  // 5. mock interviews
  if (kind === "mcq") {
    if (t === "mcq_answered" || t === "submitted") return make({ must: item.submitted || req.event?.kind === "mcq", reason: "MCQ answered" });
    if (spoke && item.submitted) {
      if (f.smallTalk) return make({ reason: "small talk" });
      if (f.isQuestion) return make({ reason: "question about an answered MCQ — answer it" });
      if (!f.complete) return make({ reason: "answered MCQ — let them finish the thought" });
      return make({ must: true, reason: "follow-up on an answered MCQ" });
    }
    return make({ reason: "MCQ in progress" });
  }

  if (kind === "conceptual") {
    if (spoke && f.smallTalk) return make({ reason: "small talk" });
    if (intent?.kind === "done") {
      const answered = substantiveAnswers(item) + (f.substantive ? 1 : 0) >= 1;
      return intent.strength === "explicit" && f.complete && answered
        ? make({ must: true, reason: "candidate finished their answer" })
        : make({ can: answered && f.complete, reason: "candidate may be done" });
    }
    if (item.submitted) {
      if (t === "submitted") return make({ can: true, reason: "written answer submitted" });
      return make({ must: f.complete && f.substantive, can: f.complete, reason: "follow-up on a submitted answer" });
    }
    if (!spoke) return make({ reason: "no new answer" });
    if (!f.substantive) return make({ reason: "short reply — not an answer yet" });
    // count exchanges (Mira's replies on this item), not candidate rows: one answer split by thinking pauses
    // into several transcript rows must not look like three answers
    const n = exchanges(item) + 1;
    return make({ must: n >= 3 && f.complete, can: n >= 2 && f.complete, reason: `answer ${n} on this question` });
  }

  // coding
  if (!item.submitted) return make({ reason: "coding in progress — only a confirmed skip moves on" });
  if (!spoke) return make({ reason: "coding submitted — discuss first" });
  if (f.smallTalk) return make({ reason: "small talk" });
  if (intent?.kind === "done") {
    return intent.strength === "explicit" && f.complete
      ? make({ must: true, reason: "candidate is done with the problem" })
      : make({ can: f.complete, offer: true, reason: "candidate may be done" });
  }
  const after = exchanges(item, item.row.submittedAt) + (f.substantive ? 1 : 0);
  return make({ can: after >= 2 && f.complete, offer: after >= 3 && f.complete, reason: `${after} answer(s) since submission` });
}

export function decide(ctx: TurnContext, req: AgentTurnRequest, f: TurnFacts): Decision {
  const item = ctx.item;
  const kind = item?.row.kind ?? null;
  const since = ctx.sinceInterviewerSec;
  const practice = ctx.practice != null;
  const mode = practice ? "practice" : "interview";

  switch (req.trigger) {
    case "session_start":
      return yes("session start");

    case "session_end":
      return yes("session end");

    case "settings_changed":
      return practice ? yes("practice settings changed") : no("not a practice session");

    case "assist_revealed":
      return practice && item ? yes("help revealed on screen") : no("not a practice item");

    case "candidate_spoke":
      return (req.utterance ?? "").trim() ? yes("candidate spoke") : no("empty utterance");

    case "item_started": {
      if (!item) return no("no current item");
      if (req.event?.resumed === true) {
        return since >= 60 && item.open && !item.solved ? yes("candidate rejoined the session") : no("rejoined moments after the last turn");
      }
      // a barged-in (cut-off) intro doesn't count
      if (item.introduced) return no("item already introduced");
      if (kind === "mcq") return f.firstMcqOfSection ? yes("first MCQ of a section") : no("MCQ streak — stay quiet");
      return yes(`${kind} item started`);
    }

    case "run_result": {
      const run = f.run;
      if (!run) return no("no run details");
      if (run.custom && !run.errorKind) return no("custom-input run");
      const lastRunTurn = item?.interviewerTurns.filter((t) => t.trigger === "run_result").at(-1);
      const sinceRunTurn = lastRunTurn ? (ctx.now - Date.parse(lastRunTurn.createdAt)) / 1000 : Infinity;
      if (run.allPassed) return f.firstGreenRun ? yes("first all-green sample run") : no("repeat green run");
      if (since < 20) return no("interviewer spoke moments ago");
      if (sinceRunTurn < (practice ? 120 : 90)) return no("already commented on a run recently — let them debug");
      return yes(run.errorKind ? `${run.errorKind} error` : "failing sample tests");
    }

    case "submitted": {
      if (!item) return no("no current item");
      if (kind === "coding" || kind === "conceptual") return yes(`${kind} submitted`);
      if (f.suggest) return yes("suggest a practice level change");
      return mcqReaction(ctx, req);
    }

    case "mcq_answered": {
      // the room fires this when an MCQ is submitted; treat it like an MCQ submission
      if (kind === "mcq" && (item?.submitted || req.event?.kind === "mcq")) {
        const d = mcqReaction(ctx, req);
        return !d.speak && f.suggest ? yes("suggest a practice level change") : d;
      }
      const changes = numberField(req.event, "changes") ?? numberField(req.event, "answerChanges") ?? 0;
      if (changes >= 3 && since >= 90) return yes("candidate is dithering between options");
      return no("MCQ answer — stay quiet");
    }

    case "coding_idle": {
      // practice keeps a failed attempt open: still check in until it's solved
      if (!item || !item.open || (item.submitted && (!practice || item.solved))) return no("no active item");
      // the same check-in never goes out twice back to back
      if (nudgedRecently(ctx)) return no("a check-in just went out");
      const lastRow = lastSpokenRow(ctx);
      const lastWasNudge = lastRow?.role === "interviewer" && lastRow.itemId === item.row.id && isNudge(lastRow);
      if (kind === "conceptual") {
        // silent after Mira's question: nudge once they've had a moment, unless they already answered
        if (lastRow?.role === "candidate") return no("candidate already answered");
        if (lastWasNudge) return no("already nudged — waiting for the candidate");
        return since >= CONCEPTUAL_IDLE_AFTER[mode] ? markNudge(ctx, "quiet after the question") : no("interviewer spoke recently");
      }
      if (kind !== "coding") return no("not a coding item");
      if (lastWasNudge && since < IDLE_AFTER[mode] * 2) return no("already checked in — let them work");
      return since >= IDLE_AFTER[mode] ? markNudge(ctx, "quiet for a while") : no("interviewer spoke recently");
    }

    case "code_progress": {
      if (kind !== "coding" || !item?.open || (item.submitted && (!practice || item.solved))) return no("not on an active coding item");
      if (since < PROGRESS_AFTER[mode]) return no("interviewer spoke recently");
      if (nudgedRecently(ctx)) return no("a check-in just went out");
      const changedChars = numberField(req.event, "changedChars") ?? 0;
      return changedChars >= 200 || codeChangedSubstantially(ctx)
        ? markNudge(ctx, "substantial new code, no explanation")
        : no("code barely changed");
    }

    case "time_warning": {
      if (!ctx.timed) return no("untimed session");
      const recent = ctx.history.some(
        (t) => t.role === "interviewer" && t.trigger === "time_warning" && ctx.now - Date.parse(t.createdAt) < 120_000,
      );
      return recent ? no("already warned") : yes("time warning");
    }
  }
}

/**
 * MCQ answered. Practice: every wrong answer gets a short explanation, right answers stay quiet. Mock
 * interviews: a wrong answer on a CS (not aptitude) MCQ gets a quick "what made you pick that?" ~30% of
 * the time.
 */
function mcqReaction(ctx: TurnContext, req: AgentTurnRequest): Decision {
  const item = ctx.item;
  if (!item) return no("no current item");
  const ev = item.evaluation;
  const wrong = ev?.kind === "mcq" ? !ev.correct : req.event?.correct === false;
  if (!wrong) return no("MCQ answered correctly — keep them moving");
  if (ctx.practice) return yes("explain a wrong answer (practice)");
  if (!item.mcq || !CS_MCQ.has(item.mcq.category)) return no("wrong aptitude MCQ — keep them moving");
  if (ctx.remainingSec < 120) return no("little time left");
  return hash32(item.row.id) % 10 < 3 ? yes("probe a wrong CS MCQ") : no("wrong MCQ, not sampled");
}

function isNudge(row: TranscriptTurnRow): boolean {
  return row.trigger === "coding_idle" || row.trigger === "code_progress";
}

function yes(reason: string): Decision {
  return { speak: true, reason };
}
function no(reason: string): Decision {
  return { speak: false, reason };
}

// ───────────────────────────── in-memory turn state ─────────────────────────────
// Per-process maps (survive HMR via globalThis). Losing them on restart is harmless: each has a fallback.

const mem = ((globalThis as unknown as { __pmAgentMem?: AgentMemory }).__pmAgentMem ??= {
  snaps: new Map(),
  nudges: new Map(),
  offers: new Map(),
  suggested: new Set(),
});
interface AgentMemory {
  /** code as it was when the interviewer last spoke about an item (code_progress) */
  snaps: Map<string, string>;
  /** interview → when the last idle / progress check-in was decided (two queued nudges racing) */
  nudges: Map<string, number>;
  /** interview → the interviewer turn that offered the next question (<<OFFER_NEXT>>); text heuristic otherwise */
  offers: Map<string, string>;
  /** practice level suggestions already spoken */
  suggested: Set<string>;
}

function cap<K, V>(m: Map<K, V>): void {
  if (m.size > 2000) m.delete(m.keys().next().value as K);
}

function nudgedRecently(ctx: TurnContext): boolean {
  const at = mem.nudges.get(ctx.interview.id);
  return at != null && ctx.now - at < 30_000;
}

function markNudge(ctx: TurnContext, reason: string): Decision {
  mem.nudges.set(ctx.interview.id, ctx.now);
  cap(mem.nudges);
  return yes(reason);
}

/** the reply `turnId` offered the next question (done.offerNext) */
export function rememberOffer(ctx: TurnContext, turnId: string): void {
  mem.offers.set(ctx.interview.id, turnId);
  cap(mem.offers);
}

function offerRemembered(ctx: TurnContext, turnId: string): boolean {
  return mem.offers.get(ctx.interview.id) === turnId;
}

/** when this server process started — its in-memory offer flags cover only lines said since */
const PROCESS_STARTED_AT = Date.now() - process.uptime() * 1000;

/** said before this process started: whether it carried <<OFFER_NEXT>> is unknown */
function saidBeforeRestart(row: TranscriptTurnRow): boolean {
  return Date.parse(row.createdAt) < PROCESS_STARTED_AT;
}

/** remember the code as it was when the interviewer last spoke about this item */
export function rememberCode(ctx: TurnContext): void {
  if (!ctx.item || !ctx.code) return;
  mem.snaps.set(`${ctx.interview.id}:${ctx.item.row.id}`, ctx.code.code);
  cap(mem.snaps);
}

function codeChangedSubstantially(ctx: TurnContext): boolean {
  if (!ctx.item || !ctx.code) return false;
  const content = ctx.item.row.content;
  const starter = content.kind === "coding" ? (content.starterCode[ctx.code.language] ?? "") : "";
  const before = mem.snaps.get(`${ctx.interview.id}:${ctx.item.row.id}`) ?? starter;
  const norm = (s: string) =>
    s
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  const old = norm(before);
  const counts = new Map<string, number>();
  for (const l of old) counts.set(l, (counts.get(l) ?? 0) + 1);
  let added = 0;
  for (const l of norm(ctx.code.code)) {
    const c = counts.get(l) ?? 0;
    if (c > 0) counts.set(l, c - 1);
    else added++;
  }
  return added >= Math.max(5, Math.round(old.length * 0.3));
}
