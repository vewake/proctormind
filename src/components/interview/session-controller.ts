"use client";
/**
 * Conversation + session orchestration for the interview room.
 *
 * A plain class (held in `useState`) exposed to React through `useSyncExternalStore` selectors, so
 * high-frequency updates (streamed captions, audio levels) only re-render the components that read them.
 *
 * Responsibilities:
 * - turn-taking: one interviewer turn at a time (AbortController per `requestAgentTurn`), a small serial queue
 *   for event triggers that waits while the candidate holds the floor (Flux StartOfTurn → EndOfTurn), instant
 *   yield when the candidate starts talking (barge-in / new turn), streamed speech via `createSpeechStream()`
 * - speculative replies: on Flux EagerEndOfTurn the reply is requested but HELD (no text, no audio) until
 *   EndOfTurn confirms the same words; TurnResumed withdraws it (server deletes the rows)
 * - natural pauses: an utterance that trails off ("…and so") waits briefly for the rest; a filler ("um",
 *   "yeah") while Mira's reply is still being prepared neither cancels that reply nor gets one of its own
 * - guarded advances (commitAction): Mira's "let's move on" only lands on the same question, if nothing the
 *   candidate did since invalidated it (epoch), after her last word plus a quiet settle; skip / end need the
 *   candidate's confirmation and then get a short grace period with Undo
 * - optimistic transcript (candidate text immediately, interviewer text as it streams; ids reconciled on done)
 * - run / submit / next / finish API calls and the triggers that go with them
 * - practice mode: hints / solution reveal, settings changes mid-session, untimed pacing
 * - coding_idle / code_progress heuristics, draft autosave, proctoring event posts
 */
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { requestAgentTurn } from "@/lib/agent-client";
import { classifyConfirmReply } from "@/lib/intent";
import { practiceTopic } from "@/lib/roles";
import { isAckOnly, isBackchannelOnly, isHesitationOnly, looksIncomplete } from "@/lib/voice";
import type { FinalUtterance, MicState, TurnThresholds, VoiceController, VoiceEngine } from "@/lib/voice";
import { PRACTICE_DIFFICULTIES } from "@/lib/types";
import type {
  AgentAction,
  AgentTrigger,
  AgentTurnRequest,
  ConfirmAction,
  ConfirmOffer,
  InterviewItemView,
  InterviewStateView,
  ItemResponse,
  Language,
  NextResponse,
  PracticeSettings,
  PracticeStats,
  ProctorEventType,
  ProctorFrameResult,
  PublicEvaluation,
  RevealRequest,
  RevealResponse,
  RunResult,
  SubmitResponse,
  TranscriptRole,
  UpdatePracticeSettingsRequest,
  VoiceMetrics,
} from "@/lib/types";
import { KIND_META } from "./meta";
import { changedChars, errorMessage, isAbortError } from "./hooks";

// ───────────────────────────── public types ─────────────────────────────

export type ChipIcon = "run" | "submit" | "item" | "time" | "info";
export type ChipTone = "neutral" | "success" | "warning" | "danger";

export interface LogEntry {
  /** stable React key (local) */
  key: string;
  serverId: string | null;
  role: TranscriptRole;
  text: string;
  itemId: string | null;
  createdAt: string;
  /** interviewer text still streaming */
  pending?: boolean;
  /** interviewer was cut off (barge-in / new utterance) */
  interrupted?: boolean;
  /** candidate typed this instead of speaking */
  typed?: boolean;
  /** system chips */
  tone?: ChipTone;
  icon?: ChipIcon;
}

/** waiting = request sent, no words yet ("thinking"); streaming = text arriving; trailing = text done, audio finishing */
export type AgentPhase = "idle" | "waiting" | "streaming" | "trailing";
export type FinishPhase = "farewell" | "report" | "done" | "error";
export type FinishReason = "user" | "time" | "done";
export type DraftStatus = "idle" | "pending" | "saving" | "saved" | "error";

/** Mira asked "want to skip this one?" / "end the interview now?" — open until `expiresAt` (epoch ms) */
export type PendingConfirm = ConfirmOffer & { expiresAt: number };

/** A confirmed skip / end waiting out its grace period (Undo cancels it). `deadline` is epoch ms. */
export interface PendingCommit {
  action: ConfirmAction;
  itemId: string | null;
  deadline: number;
}

export interface SessionSnapshot {
  items: InterviewStateView["items"];
  totalItems: number;
  currentItem: InterviewItemView | null;
  theta: number;
  evaluation: PublicEvaluation | null;
  /** the current item is the last planned one (never in practice) */
  isLast: boolean;
  log: LogEntry[];
  phase: AgentPhase;
  /** text of the current (or most recent) interviewer turn */
  caption: string;
  /** the caption belongs to a turn that is still streaming / being spoken */
  captionLive: boolean;
  begun: boolean;
  starting: boolean;
  running: boolean;
  submitting: boolean;
  advancing: boolean;
  draftStatus: DraftStatus;
  finish: { phase: FinishPhase; reason: FinishReason; error: string | null } | null;
  /** effective start of the clock (moves to the Begin click); countdown / stopwatch read this */
  startedAt: string;
  /** false = untimed practice: no countdown, no time warnings, never finishes for time */
  timed: boolean;
  /** practice sessions: current settings (null otherwise) */
  practice: PracticeSettings | null;
  practiceStats: PracticeStats | null;
  /** Mira asked the candidate to confirm a skip / end — show the confirm banner */
  pendingConfirm: PendingConfirm | null;
  /** a confirmed skip / end is counting down — show Undo */
  pendingCommit: PendingCommit | null;
  /** Mira asked "ready for the next one?" — the candidate's next turn answers it (no banner needed) */
  offerNext: boolean;
  /** a hint / solution request is in flight */
  revealing: boolean;
  /** Mira finished a turn and the candidate hasn't spoken, typed or acted since ("Your turn") */
  awaitingCandidate: boolean;
}

export interface VoiceView {
  engine: VoiceEngine;
  micState: MicState;
  error: string | null;
  interim: string;
  inputLevel: number;
  outputLevel: number;
  speaking: boolean;
  muted: boolean;
  /** the candidate is mid-turn (Flux StartOfTurn → EndOfTurn) */
  userSpeaking: boolean;
}

// ───────────────────────────── helpers ─────────────────────────────

type SpeechStream = ReturnType<VoiceController["createSpeechStream"]>;

interface ActiveTurn {
  controller: AbortController;
  stream: SpeechStream | null;
  entryKey: string | null;
  text: string;
  trigger: AgentTrigger;
  streaming: boolean;
  /** speculative (EagerEndOfTurn): deltas are buffered, nothing shown or spoken until commit */
  held: boolean;
  /** the EagerEndOfTurn transcript a held reply was started for */
  specText: string;
  buffer: string;
  committed: Promise<boolean>;
  resolveCommit: (ok: boolean) => void;
  /**
   * the candidate started a new turn before this reply said anything: it waits (buffered) until that turn
   * turns out to be a mere filler (→ resume) or real words (→ interrupted)
   */
  suspended: boolean;
  resumed: Promise<boolean> | null;
  resume: ((ok: boolean) => void) | null;
  candidateKey: string | null;
  itemId: string | null;
  /** the request answered an open skip / end confirmation */
  confirming: AgentTurnRequest["confirming"] | null;
  /** ids from the server's `done` (needed to withdraw a finished speculative exchange) */
  doneIds: string[] | null;
  /** backchannel ("Mm-hmm.") spoken while the reply is still being generated */
  fillerTimer: ReturnType<typeof setTimeout> | null;
  filler: string | null;
  /** start of the reply held back to drop a duplicate acknowledgement after a filler */
  leadBuf: string;
  leadDone: boolean;
}

interface QueuedTurn {
  req: AgentTurnRequest;
  candidateKey?: string;
  speculative?: boolean;
}

/** who decided an advance / end: Mira on her own, Mira after the candidate confirmed, or a button */
type CommitSource = "agent" | "confirmed" | "button";

interface CommitOrigin {
  itemId: string | null;
  /** controller epoch when the deciding reply arrived */
  epoch: number;
  source: CommitSource;
  trigger: AgentTrigger | null;
}

interface CommitState extends PendingCommit {
  toastId: string | number;
  timer: ReturnType<typeof setTimeout>;
  settle: (ok: boolean) => void;
  /** true once the grace period ran out, false when undone / cancelled */
  done: Promise<boolean>;
}

interface HeldUtterance {
  text: string;
  voice: VoiceMetrics;
  /** null = the candidate resumed; merge with their next utterance */
  timer: ReturnType<typeof setTimeout> | null;
}

/** if the candidate finished speaking and Mira hasn't started replying within this, answer via the fallback */
const REPLY_WATCHDOG_MS = 5_000;

/** Event triggers made moot by what the candidate just said (the reply sees the same context). */
const MOOT_AFTER_SPEECH = new Set<AgentTrigger>(["run_result", "mcq_answered", "submitted", "coding_idle", "code_progress"]);

/** after a filler, the reply shouldn't open with another acknowledgement ("Mm-hmm. Okay, so…") */
function stripLeadingAck(text: string): string {
  const rest = text.replace(/^\s*(?:okay|ok|right|got it|mm-?hmm|sure|alright|all right|yeah|yes)\b[\s,.!—–-]*/i, "");
  return rest === text ? text : rest.charAt(0).toUpperCase() + rest.slice(1);
}

const FILLERS = ["Mm-hmm.", "Okay.", "Right."];
/** play a short backchannel if the reply hasn't started this long after the candidate finished */
const BACKCHANNEL_AFTER_MS = 500;

function sameWords(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .join(" ");
  return norm(a) === norm(b);
}

/** Triggers that are stale once the candidate takes the floor. */
const SOFT_TRIGGERS = new Set<AgentTrigger>(["coding_idle", "code_progress", "time_warning"]);

/** idle nudges / progress check-ins; untimed practice is far more patient */
const PACING = {
  timed: { idleAfterMs: 90_000, progressEveryMs: 150_000, conceptualIdleMs: 20_000 },
  untimed: { idleAfterMs: 240_000, progressEveryMs: 300_000, conceptualIdleMs: 45_000 },
} as const;
const PROGRESS_MIN_CHARS = 120;
const FAREWELL_MAX_MS = 12_000;
const REPORT_MIN_MS = 1_800;

/** an advance waits at most this long for Mira's last sentence to finish playing */
const SPEECH_DONE_MAX_MS = 8_000;
/** …then this long of quiet: any sign of life (speech, interim words, typing, code edits) calls it off */
const SETTLE_MS = 1_500;
/** confirmed skip / end by voice: time to change your mind (toast with Undo) */
const COMMIT_GRACE_MS = 5_000;
/** "End" on the confirm banner: shorter, the tap itself was deliberate */
const BUTTON_END_GRACE_MS = 3_000;
/** a pending skip / end waits this long for the candidate to finish a sentence before giving up */
const COMMIT_TALK_WAIT_MS = 10_000;
/** a final utterance that trails off ("…and so") waits this long for the candidate to continue */
const INCOMPLETE_HOLD_MS = 900;
/** after a confirm offer times out, a clear yes / no still answers it for this long */
const CONFIRM_LAPSE_MS = 12_000;
/** time's up: let the candidate finish their sentence first (the server allows a grace period) */
const TIME_UP_WAIT_MS = 10_000;

/** end-of-turn patience: thinking pauses are normal while explaining or coding; MCQ replies are short */
const PATIENT_TURNS: TurnThresholds = { eotThreshold: 0.8, eotTimeoutMs: 6_000 };
const QUICK_TURNS: TurnThresholds = { eotThreshold: 0.7, eotTimeoutMs: 5_000 };

const nowIso = () => new Date().toISOString();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function abortPromise(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

/** Polls `done` every 100 ms: true once it holds, false on `bail()` or after `ms`. */
function waitFor(done: () => boolean, ms: number, bail: () => boolean = () => false): Promise<boolean> {
  const until = Date.now() + ms;
  return new Promise((resolve) => {
    const check = () => {
      if (bail()) return resolve(false);
      if (done()) return resolve(true);
      if (Date.now() >= until) return resolve(false);
      setTimeout(check, 100);
    };
    check();
  });
}

/** Upper bound for how long we let a turn's speech play before moving the queue on. */
function speechBudgetMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(60_000, Math.max(4_000, words * 430 + 2_500));
}

function clip(s: string | undefined | null, n: number): string | null {
  if (s == null) return null;
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function isLastSeq(seq: number, totalItems: number, practice: boolean): boolean {
  return !practice && totalItems > 0 && seq >= totalItems;
}

export function scoreOf(e: PublicEvaluation): number {
  if (e.kind === "coding") return e.correctness;
  if (e.kind === "mcq") return e.correct ? 1 : 0;
  return e.score;
}

export function summarizeRun(r: RunResult, custom: boolean): Record<string, unknown> {
  const firstFail = r.tests.find((t) => t.status !== "passed" && !t.hidden);
  return {
    custom,
    status: r.status,
    passed: r.passed,
    total: r.total,
    maxTimeMs: r.maxTimeMs,
    firstFailing:
      firstFail && !custom
        ? {
            index: firstFail.index,
            status: firstFail.status,
            input: clip(firstFail.input, 300),
            expected: clip(firstFail.expected, 200),
            actual: clip(firstFail.actual, 200),
            stderr: clip(firstFail.stderr, 300),
          }
        : null,
    compileError: clip(r.compileOutput, 600),
  };
}

function summarizeEvaluation(e: PublicEvaluation): Record<string, unknown> {
  if (e.kind === "coding") {
    return {
      kind: "coding",
      status: e.run.status,
      passed: e.run.passed,
      total: e.run.total,
      hiddenTotal: e.run.tests.filter((t) => t.hidden).length,
      measuredComplexity: e.complexity?.estimated ?? null,
      staticScore: e.static.score,
      correctness: e.correctness,
      efficiency: e.efficiency,
      compileError: clip(e.run.compileOutput, 400),
    };
  }
  if (e.kind === "mcq") return { kind: "mcq", correct: e.correct, choiceIndex: e.choiceIndex, answerIndex: e.answerIndex };
  return {
    kind: "conceptual",
    score: e.score,
    covered: e.coveredPoints.length,
    missed: e.missedPoints.length,
  };
}

function runChip(r: RunResult, custom: boolean, practice: boolean): { text: string; tone: ChipTone } {
  // practice is for learning: results are information, never an alarm
  const soft = (tone: ChipTone): ChipTone => (practice && tone === "danger" ? "neutral" : tone);
  if (r.status === "compile_error") return { text: "Ran code · compile error", tone: soft("danger") };
  if (custom) return { text: r.status === "ok" ? "Ran with custom input" : `Custom run · ${r.status.replace("_", " ")}`, tone: "neutral" };
  const tone: ChipTone = r.total > 0 && r.passed === r.total ? "success" : r.passed > 0 ? "warning" : "danger";
  return { text: `Ran code · ${r.passed}/${r.total} passed`, tone: soft(tone) };
}

/**
 * Mock interviews don't grade out loud mid-session (no scores, no red); practice shows a friendly result.
 */
function submitChip(e: PublicEvaluation, practice: boolean): { text: string; tone: ChipTone } {
  if (!practice) {
    if (e.kind === "coding") return { text: "Code submitted", tone: "neutral" };
    if (e.kind === "mcq") return { text: "Answer submitted", tone: "neutral" };
    return { text: "Answer saved", tone: "neutral" };
  }
  if (e.kind === "coding") {
    if (e.run.total > 0 && e.run.passed === e.run.total) return { text: "Solved", tone: "success" };
    if (e.run.status === "compile_error") return { text: "Submitted · didn't compile", tone: "neutral" };
    return { text: `${e.run.passed} of ${e.run.total} tests passed`, tone: "neutral" };
  }
  if (e.kind === "mcq") return e.correct ? { text: "Correct", tone: "success" } : { text: "Not quite — see the explanation", tone: "neutral" };
  const points = e.coveredPoints.length + e.missedPoints.length;
  if (e.score >= 0.7) return { text: "Strong answer", tone: "success" };
  return { text: points > 0 ? `Covered ${e.coveredPoints.length} of ${points} key points` : "Answer reviewed", tone: "neutral" };
}

function settingsChip(prev: PracticeSettings | null, next: PracticeSettings): string {
  const parts: string[] = [];
  if (prev?.difficulty !== next.difficulty) parts.push(`${PRACTICE_DIFFICULTIES[next.difficulty].label} difficulty`);
  if (prev?.kinds.join() !== next.kinds.join()) parts.push(next.kinds.map((k) => KIND_META[k].label).join(", "));
  if (prev?.topics.join() !== next.topics.join()) {
    const labels = next.topics.map((t) => practiceTopic(t)?.label ?? t);
    parts.push(labels.length === 0 ? "Mixed topics" : labels.length <= 2 ? labels.join(", ") : `${labels.length} topics`);
  }
  return `${parts.length ? parts.join(" · ") : "Settings saved"} · from the next question`;
}

export function friendlyError(err: unknown): string {
  if (err instanceof ApiError && err.status === 503) {
    return "Running code is paused for a moment. Your code is saved — keep talking through your approach and try again shortly.";
  }
  if (err instanceof ApiError && err.status === 401) return "Your session expired. Sign in again to continue.";
  return errorMessage(err);
}

function toLogEntry(t: InterviewStateView["transcript"][number]): LogEntry {
  return {
    key: t.id,
    serverId: t.id,
    role: t.role,
    text: t.text,
    itemId: t.itemId,
    createdAt: t.createdAt,
  };
}

// ───────────────────────────── controller ─────────────────────────────

export class SessionController {
  readonly id: string;
  readonly initial: InterviewStateView;

  private snap: SessionSnapshot;
  private listeners = new Set<() => void>();

  private voice: VoiceController | null = null;
  private voiceView: VoiceView = {
    engine: "none",
    micState: "idle",
    error: null,
    interim: "",
    inputLevel: 0,
    outputLevel: 0,
    speaking: false,
    muted: false,
    userSpeaking: false,
  };
  private voiceListeners = new Set<() => void>();
  private navigate: (url: string) => void = (url) => window.location.assign(url);

  private active: ActiveTurn | null = null;
  private queue: QueuedTurn[] = [];
  /** the candidate holds the floor (synchronous mirror of Flux StartOfTurn → EndOfTurn) */
  private userTalking = false;
  /**
   * Bumped by every sign of candidate activity (speech start, utterance, typed message, code edit). A reply's
   * advance only lands if the epoch is still the one it was decided in.
   */
  private epoch = 0;
  /** an advance / end is being carried out: event turns wait, a second decision is dropped */
  private committing = false;
  private commit: CommitState | null = null;
  /** Mira's advance waiting for her last word + the settle; an acknowledgement from the candidate re-syncs its epoch */
  private pendingAdvance: { epoch: number } | null = null;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;
  /** an offer that just timed out: a clear yes / no typed or said right after still answers it */
  private lapsedConfirm: { offer: PendingConfirm; until: number } | null = null;
  /** a final utterance that trailed off, waiting briefly for the rest */
  private heldUtt: HeldUtterance | null = null;
  private keytermItemId: string | null = null;
  private backchannelCount = 0;
  /** Date.now() when Mira last started producing a reply (first delta) / finished speaking */
  private lastReplyStartAt = 0;
  private lastInterviewerEndAt = 0;
  private replyWatch: ReturnType<typeof setTimeout> | null = null;
  /** last idle nudge (conceptual silence / coding idle): one per silent stretch */
  private lastNudgeAt = 0;
  private seq = 0;
  private lastAgentErrorAt = 0;

  private code: { language: Language; code: string } | null = null;
  private lastSnapshotCode = "";
  private lastActivityAt = Date.now();
  private lastProgressAt = Date.now();
  private tickTimer: number | null = null;

  private pendingDraft: { itemId: string; draft: ItemResponse } | null = null;
  private draftTimer: number | null = null;
  /** the draft save in flight (see flushDraft) */
  private draftSaving: Promise<void> | null = null;
  /** conceptual items with a typed answer in the box (graded on /next like a spoken one) */
  private typedAnswers = new Set<string>();

  private timeWarned = false;
  private timeUpWaiting = false;
  private finishStarted = false;
  private skipFarewell: (() => void) | null = null;
  private mounted = false;

  constructor(initial: InterviewStateView) {
    this.id = initial.id;
    this.initial = initial;
    const item = initial.currentItem;
    const practice = initial.mode === "practice";
    this.snap = {
      items: initial.items,
      totalItems: initial.totalItems,
      currentItem: item,
      theta: initial.theta,
      evaluation: item?.evaluation ?? null,
      isLast: item ? isLastSeq(item.seq, initial.totalItems, practice) : false,
      log: initial.transcript.map(toLogEntry),
      phase: "idle",
      caption: [...initial.transcript].reverse().find((t) => t.role === "interviewer")?.text ?? "",
      captionLive: false,
      begun: false,
      starting: false,
      running: false,
      submitting: false,
      advancing: false,
      draftStatus: "idle",
      finish: null,
      startedAt: initial.startedAt,
      // older payloads may lack `timed`: a zero duration is untimed either way
      timed: initial.timed !== false && initial.durationMin > 0,
      practice: initial.practice ?? null,
      practiceStats: initial.practiceStats ?? null,
      pendingConfirm: null,
      pendingCommit: null,
      offerNext: false,
      revealing: false,
      awaitingCandidate: false,
    };
  }

  private get practiceMode(): boolean {
    return this.initial.mode === "practice";
  }

  // ── store plumbing ──
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };
  getSnapshot = () => this.snap;

  subscribeVoice = (cb: () => void) => {
    this.voiceListeners.add(cb);
    return () => {
      this.voiceListeners.delete(cb);
    };
  };
  getVoiceView = () => this.voiceView;

  private set(patch: Partial<SessionSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((l) => l());
  }

  // ── wiring from React ──
  attachVoice(v: VoiceController) {
    this.voice = v;
    const prev = this.voiceView;
    if (
      prev.engine !== v.engine ||
      prev.micState !== v.micState ||
      prev.error !== v.error ||
      prev.interim !== v.interim ||
      prev.inputLevel !== v.inputLevel ||
      prev.outputLevel !== v.outputLevel ||
      prev.speaking !== v.speaking ||
      prev.muted !== v.muted ||
      prev.userSpeaking !== v.userSpeaking
    ) {
      if (v.interim && v.interim !== prev.interim) this.lastActivityAt = Date.now();
      this.voiceView = {
        engine: v.engine,
        micState: v.micState,
        error: v.error,
        interim: v.interim,
        inputLevel: v.inputLevel,
        outputLevel: v.outputLevel,
        speaking: v.speaking,
        muted: v.muted,
        userSpeaking: v.userSpeaking,
      };
      this.voiceListeners.forEach((l) => l());
    }
  }

  /** non-reactive volume getters for the WebGL orb (read every frame) */
  getInputVolume = () => this.voice?.getInputVolume() ?? 0;
  getOutputVolume = () => this.voice?.getOutputVolume() ?? 0;

  attachNavigate(fn: (url: string) => void) {
    this.navigate = fn;
  }

  /** Called from an effect; returns the cleanup. Safe to call repeatedly (StrictMode). */
  mount = () => {
    this.mounted = true;
    window.addEventListener("pagehide", this.onPageHide);
    if (this.snap.begun) this.startTicking();
    return () => {
      this.mounted = false;
      window.removeEventListener("pagehide", this.onPageHide);
      this.stopTicking();
      this.onPageHide();
    };
  };

  // ── log helpers ──
  private key() {
    this.seq += 1;
    return `l${this.seq}_${Date.now().toString(36)}`;
  }
  private appendLog(e: LogEntry) {
    this.set({ log: [...this.snap.log, e] });
  }
  private patchLog(key: string, patch: Partial<LogEntry>) {
    const idx = this.snap.log.findIndex((e) => e.key === key);
    if (idx < 0) return;
    const log = this.snap.log.slice();
    log[idx] = { ...log[idx], ...patch };
    this.set({ log });
  }
  private removeLog(key: string) {
    this.set({ log: this.snap.log.filter((e) => e.key !== key) });
  }
  private chip(text: string, tone: ChipTone = "neutral", icon: ChipIcon = "info") {
    this.appendLog({
      key: this.key(),
      serverId: null,
      role: "system",
      text,
      itemId: this.snap.currentItem?.id ?? null,
      createdAt: nowIso(),
      tone,
      icon,
    });
  }

  // ── accessors used by UI hooks ──
  getItemId = () => this.snap.currentItem?.id ?? null;

  // ───────────────────────────── conversation ─────────────────────────────

  private finalizeReq(req: AgentTurnRequest): AgentTurnRequest {
    const item = this.snap.currentItem;
    let out = req;
    if (!out.code && item && item.kind === "coding" && out.itemId === item.id && this.code) {
      out = { ...out, code: this.code };
    }
    if (out.code) this.lastSnapshotCode = out.code.code;
    return out;
  }

  private enqueue(req: AgentTurnRequest, candidateKey?: string) {
    if (this.finishStarted) return;
    if (req.trigger === "candidate_spoke") {
      this.queue.unshift({ req, candidateKey });
      if (req.event?.fallback !== true) this.armReplyWatchdog({ req, candidateKey });
    } else {
      // coalesce: keep only the latest event of a kind per item
      this.queue = this.queue.filter((q) => !(q.req.trigger === req.trigger && q.req.itemId === req.itemId));
      this.queue.push({ req, candidateKey });
    }
    this.pump();
  }

  private pump() {
    if (this.active || !this.snap.begun || this.finishStarted) return;
    // never talk over the candidate (or into a half-finished thought), and start nothing new while an advance is
    // under way: event turns wait, the candidate's own reply goes first
    const hold = this.userTalking || this.heldUtt !== null || this.committing || this.snap.advancing;
    const idx = hold ? this.queue.findIndex((q) => q.req.trigger === "candidate_spoke") : 0;
    if (idx < 0 || !this.queue[idx]) return;
    const [next] = this.queue.splice(idx, 1);
    void this.runTurn(next).finally(() => this.pump());
  }

  private showInterviewerText(turn: ActiveTurn, itemId: string | null, pending: boolean, serverId?: string) {
    if (!turn.entryKey) {
      turn.entryKey = this.key();
      this.appendLog({
        key: turn.entryKey,
        serverId: serverId ?? null,
        role: "interviewer",
        text: turn.text,
        itemId,
        createdAt: nowIso(),
        pending,
      });
    } else {
      this.patchLog(turn.entryKey, { text: turn.text, pending, ...(serverId ? { serverId } : {}) });
    }
    this.set({ caption: turn.text, captionLive: true, ...(pending ? { phase: "streaming" as const } : {}) });
  }

  private async runTurn(q: QueuedTurn): Promise<void> {
    const controller = new AbortController();
    let resolveCommit!: (ok: boolean) => void;
    const committed = new Promise<boolean>((r) => (resolveCommit = r));
    const turn: ActiveTurn = {
      controller,
      stream: null,
      entryKey: null,
      text: "",
      trigger: q.req.trigger,
      streaming: false,
      held: Boolean(q.speculative),
      specText: q.speculative ? (q.req.utterance ?? "") : "",
      buffer: "",
      committed,
      resolveCommit,
      suspended: false,
      resumed: null,
      resume: null,
      candidateKey: q.candidateKey ?? null,
      itemId: q.req.itemId,
      confirming: q.req.confirming ?? null,
      doneIds: null,
      fillerTimer: null,
      filler: null,
      leadBuf: "",
      leadDone: false,
    };
    if (!turn.held) resolveCommit(true);
    this.active = turn;
    /** Mira had just asked something: if this turn ends up silent, it is still the candidate's turn */
    const wasAwaiting = this.snap.awaitingCandidate;
    if (!turn.held) this.set({ phase: "waiting", captionLive: false, awaitingCandidate: false });
    if (!turn.held && q.req.trigger === "candidate_spoke") this.armBackchannel(turn, q.req.utterance ?? "");
    const alive = () => this.active === turn && !controller.signal.aborted;
    const req = this.finalizeReq(q.req);
    /** what the reply asked the room to do, dispatched once the turn is over */
    let decided: { action: AgentAction; origin: CommitOrigin; opened: CommitState | null } | null = null;

    try {
      const res = await requestAgentTurn(this.id, req, {
        signal: controller.signal,
        onDelta: (delta) => {
          if (!alive() || !delta) return;
          turn.text += delta;
          if (turn.held || turn.suspended) {
            turn.buffer += delta;
            return;
          }
          if (!turn.streaming) this.lastReplyStartAt = Date.now();
          turn.streaming = true;
          this.speakDelta(turn, delta);
          this.showInterviewerText(turn, q.req.itemId, true);
        },
      });
      if (res) turn.doneIds = [res.candidateTurnId, res.turnId].filter((x): x is string => Boolean(x));
      // a speculative reply waits here until the candidate's turn really ends (or is withdrawn)…
      if (turn.held && !(await turn.committed)) return;
      // …and a reply on hold waits for the candidate's filler to pass
      if (turn.resumed && !(await turn.resumed)) return;
      if (!alive()) return;
      const epoch = this.epoch;
      turn.streaming = false;
      if (turn.candidateKey && res?.candidateTurnId) this.patchLog(turn.candidateKey, { serverId: res.candidateTurnId });

      if (res?.confirm) this.openConfirm(res.confirm);
      if (res?.offerNext && !this.snap.offerNext) this.set({ offerNext: true });
      if (res?.action) {
        const origin: CommitOrigin = { itemId: q.req.itemId, epoch, source: turn.confirming ? "confirmed" : "agent", trigger: q.req.trigger };
        const kind = this.commitKindFor(res.action, origin);
        // a confirmed skip / end shows its Undo toast while Mira says "Okay, skipping this one."
        decided = { action: res.action, origin, opened: kind ? this.openCommit(kind, origin.itemId, COMMIT_GRACE_MS) : null };
      }

      if (!res || (!res.text && !turn.text)) {
        // the interviewer chose silence — normal (possibly with an action, e.g. advance after an MCQ)
        turn.stream?.cancel();
        if (turn.entryKey) this.removeLog(turn.entryKey);
        if (wasAwaiting && !res?.action && alive() && !this.userTalking) this.set({ awaitingCandidate: true });
        return;
      }

      if (!turn.text && res.text) {
        // reply arrived whole (no deltas) — speak it in one go
        this.lastReplyStartAt = Date.now();
        turn.text = res.text;
        this.speakDelta(turn, res.text);
      } else if (res.text) {
        turn.text = res.text;
      }
      if (!turn.text) {
        turn.stream?.cancel();
        return;
      }
      this.showInterviewerText(turn, q.req.itemId, false, res.turnId);
      this.set({ phase: "trailing" });
      this.flushLead(turn);

      const ended = turn.stream ? turn.stream.end().catch(() => undefined) : Promise.resolve();
      await Promise.race([ended, abortPromise(controller.signal), sleep(speechBudgetMs(turn.text))]);
      if (alive()) {
        this.lastInterviewerEndAt = Date.now();
        if (q.req.trigger !== "session_end" && !this.userTalking) this.set({ awaitingCandidate: true });
      }
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      if (turn.held) {
        turn.resolveCommit(false);
        return; // a failed speculative request is simply retried normally at EndOfTurn
      }
      turn.stream?.cancel();
      if (turn.entryKey) this.patchLog(turn.entryKey, { pending: false });
      // the candidate spoke and must get an answer: retry right away with the scripted interviewer
      if (q.req.trigger === "candidate_spoke" && q.req.event?.fallback !== true) this.fireFallback(q);
      else this.reportAgentError(err);
    } finally {
      if (turn.fillerTimer) clearTimeout(turn.fillerTimer);
      if (this.active === turn) {
        this.active = null;
        this.set({ phase: "idle", captionLive: false });
      }
      // an interrupted reply's "let's move on" is void (the interruption was the candidate); a confirmed
      // skip / end is governed by its own grace period (Undo, or real words from the candidate, cancel it)
      if (decided && (decided.opened || !controller.signal.aborted)) void this.commitAction(decided.action, decided.origin, decided.opened);
    }
  }

  // ───────────────────────────── advancing / ending ─────────────────────────────

  /** skip / end that needs the grace period, or null for a plain advance */
  private commitKindFor(action: AgentAction, o: CommitOrigin): ConfirmAction | null {
    if (action === "end") return "end";
    const item = this.snap.currentItem;
    if (o.source === "confirmed" && item && item.id === o.itemId && item.status === "active") return "skip";
    return null;
  }

  /** the candidate isn't mid-sentence (talking, interim words, or a trailing-off utterance on hold) */
  private candidateQuiet(): boolean {
    return !this.userTalking && !this.voiceView.interim && this.heldUtt === null;
  }

  /** a reply to something the candidate said is queued / in flight / about to be sent */
  private candidateReplyPending(): boolean {
    return (
      this.active?.trigger === "candidate_spoke" ||
      this.queue.some((q) => q.req.trigger === "candidate_spoke") ||
      this.heldUtt !== null
    );
  }

  private dropAction(action: AgentAction, why: string) {
    console.info(`[interview] ${action} not applied: ${why}`);
  }

  /**
   * Mira decided the question is done ("advance") or the session should end. Guards, in order: same item,
   * same epoch, candidate not talking; Mira never leaves an unanswered coding problem / MCQ on her own; her
   * sentence finishes, then a quiet settle — every guard is re-checked after each wait. If the candidate
   * speaks meanwhile they're heard out: an acknowledgement ("okay", "sure") keeps the advance (onUtterance
   * re-syncs its epoch), anything else voids it. Skip / end go through the grace period instead
   * (commitDestructive). A voiced conceptual answer is graded by the server on /next.
   */
  private async commitAction(action: AgentAction, o: CommitOrigin, opened: CommitState | null = null): Promise<void> {
    if (opened) return this.commitDestructive(opened.action, o, opened);
    const kind = this.commitKindFor(action, o);
    if (kind) return this.commitDestructive(kind, o, null);
    if (this.committing) return this.dropAction(action, "another advance is under way");
    const sameItem = () => !this.finishStarted && (this.snap.currentItem?.id ?? null) === o.itemId;
    if (o.source === "button") return sameItem() ? this.advance({ source: "button" }) : undefined;
    const item = this.snap.currentItem;
    if (item && item.id === o.itemId && item.status === "active" && item.kind !== "conceptual" && !item.evaluation) {
      return this.dropAction(action, `unanswered ${item.kind} item`);
    }
    if (this.snap.pendingConfirm) return this.dropAction(action, "a confirmation is open");
    if (this.snap.offerNext && o.trigger !== "candidate_spoke") return this.dropAction(action, "waiting for the answer to 'ready for the next one?'");
    const pending = { epoch: o.epoch };
    const current = () => this.pendingAdvance === pending && sameItem() && pending.epoch === this.epoch;
    const ok = () => current() && this.candidateQuiet();
    if (!sameItem() || o.epoch !== this.epoch || !this.candidateQuiet()) return this.dropAction(action, "stale");
    this.committing = true;
    this.pendingAdvance = pending;
    try {
      // let her finish the sentence ("…let's move to the next one.")
      await waitFor(
        () => !this.voiceView.speaking && !this.active,
        SPEECH_DONE_MAX_MS,
        () => !sameItem() || (pending.epoch !== this.epoch && this.candidateQuiet()),
      );
      for (let round = 0; ; round++) {
        // mid-sentence? hear them out first
        await waitFor(() => this.candidateQuiet(), COMMIT_TALK_WAIT_MS, () => !sameItem() || this.pendingAdvance !== pending);
        if (!ok()) return this.dropAction(action, "the candidate took the floor");
        if (await this.settle(ok)) break;
        if (round >= 2) return this.dropAction(action, "the candidate is still going");
      }
      // backstop: never cut off the reply to something the candidate just said
      if (this.candidateReplyPending()) return this.dropAction(action, "a reply to the candidate is pending");
      await this.advance({ source: o.source, guard: ok });
    } finally {
      if (this.pendingAdvance === pending) this.pendingAdvance = null;
      this.committing = false;
      this.pump();
    }
  }

  /** a quiet moment after Mira's last word; false as soon as the candidate shows any sign of life */
  private settle(ok: () => boolean): Promise<boolean> {
    const since = Date.now();
    return waitFor(
      () => Date.now() - since >= SETTLE_MS,
      SETTLE_MS + 1_000,
      () => !ok() || this.lastActivityAt > since || this.voiceView.speaking || this.active !== null,
    );
  }

  /**
   * Confirmed skip / end: Mira's confirmation line plays, the grace period (toast with Undo) runs out, the
   * candidate isn't mid-sentence — then /next or /finish. Undo, an item change or real words cancel it.
   */
  private async commitDestructive(kind: ConfirmAction, o: CommitOrigin, opened: CommitState | null): Promise<void> {
    const sameItem = () => (this.snap.currentItem?.id ?? null) === o.itemId;
    if (this.finishStarted || !sameItem()) {
      if (opened && this.commit === opened) this.cancelCommit(false);
      return;
    }
    // opened when the reply arrived: if it's gone, it was undone / cancelled — don't bring it back
    if (opened && this.commit !== opened) return;
    const c = opened ?? this.openCommit(kind, o.itemId, o.source === "button" ? BUTTON_END_GRACE_MS : COMMIT_GRACE_MS);
    // another advance is finishing its checks — it will bail on the new epoch; wait for it
    await waitFor(() => !this.committing, COMMIT_TALK_WAIT_MS);
    const alive = () => this.commit === c && !this.finishStarted && sameItem();
    if (!alive()) return;
    this.committing = true;
    try {
      await waitFor(() => !this.voiceView.speaking, SPEECH_DONE_MAX_MS, () => !alive());
      if (!alive() || !(await c.done) || !alive()) return;
      // mid-sentence? let them finish (an acknowledgement is swallowed, real words cancel — see onUtterance)
      await waitFor(() => !this.userTalking && this.heldUtt === null, COMMIT_TALK_WAIT_MS, () => !alive());
      if (!alive()) return;
      if (this.userTalking || this.heldUtt) {
        this.cancelCommit(true);
        return;
      }
      this.cancelCommit(false);
      if (kind === "end") {
        void this.finish("user");
        return;
      }
      await this.advance({ source: "confirmed" });
    } finally {
      this.committing = false;
      this.pump();
    }
  }

  private openCommit(action: ConfirmAction, itemId: string | null, graceMs: number): CommitState {
    this.cancelCommit(false);
    let settle!: (ok: boolean) => void;
    const done = new Promise<boolean>((r) => (settle = r));
    const timer = setTimeout(() => settle(true), graceMs);
    const ending = action === "end";
    const toastId = toast(ending ? (this.practiceMode ? "Finishing practice" : "Ending the interview") : "Skipping this question", {
      description: ending
        ? "Tap Undo to keep going."
        : this.practiceMode
          ? "Tap Undo to keep working on it."
          : "It counts as unanswered. Tap Undo to keep working on it.",
      duration: Number.POSITIVE_INFINITY,
      action: { label: "Undo", onClick: () => void this.undoPending() },
    });
    const c: CommitState = { action, itemId, deadline: Date.now() + graceMs, toastId, timer, settle, done };
    this.commit = c;
    this.set({ pendingCommit: { action, itemId, deadline: c.deadline } });
    return c;
  }

  /** drop the pending skip / end; `kept` = the candidate changed their mind (leave a note in the transcript) */
  private cancelCommit(kept: boolean) {
    const c = this.commit;
    if (!c) return;
    this.commit = null;
    clearTimeout(c.timer);
    c.settle(false);
    toast.dismiss(c.toastId);
    if (this.snap.pendingCommit) this.set({ pendingCommit: null });
    if (kept) {
      const text = c.action === "skip" ? "Kept this question" : this.practiceMode ? "Practice continues" : "Interview continues";
      this.chip(text, "neutral", "info");
      // Mira's "Okay, skipping this one." would now contradict what happens: leave the caption empty
      if (!this.snap.captionLive) this.set({ caption: "" });
    }
  }

  /** Undo on the toast / banner: the confirmed skip / end is cancelled during its grace period */
  undoPending = async (): Promise<void> => {
    if (!this.commit) return;
    this.epoch++;
    this.lastActivityAt = Date.now();
    // Mira's "Okay, skipping this one." / "Sure, let's wrap up." is void now: stop it mid-sentence
    if (this.active && !this.active.held) this.interrupt();
    this.cancelCommit(true);
  };

  private openConfirm(c: ConfirmOffer) {
    const item = this.snap.currentItem;
    if (c.itemId !== null && item?.id !== c.itemId) return;
    this.clearConfirm();
    const ttl = Math.max(4_000, c.ttlMs || 15_000);
    this.set({ pendingConfirm: { ...c, expiresAt: Date.now() + ttl } });
    this.armConfirmExpiry(c.id, ttl);
  }

  private armConfirmExpiry(id: string, ms: number) {
    this.confirmTimer = setTimeout(() => {
      this.confirmTimer = null;
      if (this.snap.pendingConfirm?.id !== id) return;
      // they're answering right now — keep it open until the answer is in
      if (this.userTalking || this.heldUtt) return this.armConfirmExpiry(id, 1_000);
      this.lapsedConfirm = { offer: this.snap.pendingConfirm, until: Date.now() + CONFIRM_LAPSE_MS };
      this.set({ pendingConfirm: null });
    }, ms);
  }

  private clearConfirm() {
    if (this.confirmTimer) clearTimeout(this.confirmTimer);
    this.confirmTimer = null;
    this.lapsedConfirm = null;
    if (this.snap.pendingConfirm) this.set({ pendingConfirm: null });
  }

  /** the next candidate turn answers an open confirmation (consumed by the turn that is actually sent) */
  private confirmingFor(itemId: string | null, consume: boolean, text?: string): AgentTurnRequest["confirming"] {
    let c = this.snap.pendingConfirm;
    if (!c && text !== undefined) {
      // the banner ran out a moment ago (typing "yes" takes a few seconds): a clear yes / no in the very next
      // turn, on the same question, still answers it
      const l = this.lapsedConfirm;
      if (l && Date.now() < l.until && l.offer.itemId === itemId && classifyConfirmReply(text, l.offer.action) !== "other") c = l.offer;
    }
    // whatever the next candidate turn says, a lapsed offer is spent by it
    if (consume) this.lapsedConfirm = null;
    if (!c || (c.itemId !== null && c.itemId !== itemId)) return undefined;
    if (consume) this.clearConfirm();
    return { id: c.id, action: c.action };
  }

  /** Confirm banner "Skip" / "End": a skip happens right away; an end gets a short grace period with Undo */
  confirmPending = async (): Promise<void> => {
    const c = this.snap.pendingConfirm;
    if (!c || !this.snap.begun || this.finishStarted) return;
    this.clearConfirm();
    const itemId = this.snap.currentItem?.id ?? null;
    if (c.itemId !== null && c.itemId !== itemId) return;
    this.epoch++;
    this.lastActivityAt = Date.now();
    this.interrupt();
    if (c.action === "end") await this.commitAction("end", { itemId, epoch: this.epoch, source: "button", trigger: null });
    else await this.advance({ source: "button" });
  };

  /** Confirm banner "Keep working": the offer is dropped; what they say next is an ordinary turn */
  dismissPending = async (): Promise<void> => {
    if (!this.snap.pendingConfirm) return;
    this.clearConfirm();
    this.lastActivityAt = Date.now();
  };

  /** "Move on" (secondary link on conceptual items): straight to the next question — the server grades what was said */
  moveOn = () => {
    const item = this.snap.currentItem;
    if (!item || !this.snap.begun) return;
    this.interrupt();
    void this.advance({ source: "button" });
  };

  /** the candidate finished speaking: make sure Mira answers (watchdog → scripted fallback) */
  private armReplyWatchdog(q: QueuedTurn) {
    if (this.replyWatch) clearTimeout(this.replyWatch);
    const since = Date.now();
    this.replyWatch = setTimeout(() => {
      this.replyWatch = null;
      if (this.finishStarted || this.userTalking || this.lastReplyStartAt >= since) return;
      this.fireFallback(q);
    }, REPLY_WATCHDOG_MS);
  }

  private fireFallback(q: QueuedTurn) {
    if (this.finishStarted || q.req.event?.fallback === true) return;
    if (this.replyWatch) clearTimeout(this.replyWatch);
    this.replyWatch = null;
    const cur = this.active;
    if (cur?.trigger === "candidate_spoke" && !cur.held) this.interrupt();
    this.queue = this.queue.filter((x) => x.req.trigger !== "candidate_spoke");
    this.enqueue({ ...q.req, event: { ...(q.req.event ?? {}), speculative: false, fallback: true } }, q.candidateKey);
  }

  /** route reply text to speech; after a filler, hold the opening words to drop a duplicate "Okay," */
  private speakDelta(turn: ActiveTurn, delta: string) {
    if (!turn.stream) turn.stream = this.voice?.createSpeechStream() ?? null;
    if (turn.filler && !turn.leadDone) {
      turn.leadBuf += delta;
      if (turn.leadBuf.length < 18 && !/[.,!?—]/.test(turn.leadBuf)) return;
      this.flushLead(turn);
      return;
    }
    turn.stream?.push(delta);
  }

  private flushLead(turn: ActiveTurn) {
    if (!turn.filler || turn.leadDone) return;
    turn.leadDone = true;
    const rest = stripLeadingAck(turn.leadBuf);
    turn.leadBuf = "";
    if (rest) turn.stream?.push(rest);
  }

  /**
   * Natural pacing: if a longer answer (not a question) is followed by ~0.8 s of silence because the reply
   * is still being generated, Mira backchannels ("Mm-hmm.") — at most every other such turn.
   */
  private armBackchannel(turn: ActiveTurn, utterance: string) {
    if (this.voiceView.engine !== "deepgram") return;
    const text = utterance.trim();
    if (text.split(/\s+/).length < 6 || /\?\s*$/.test(text)) return;
    if (this.backchannelCount++ % 2 === 1) return;
    turn.fillerTimer = setTimeout(() => {
      turn.fillerTimer = null;
      if (this.active !== turn || turn.streaming || turn.held || turn.suspended || this.userTalking || turn.controller.signal.aborted) return;
      if (!turn.stream) turn.stream = this.voice?.createSpeechStream() ?? null;
      if (!turn.stream?.say) return;
      const filler = FILLERS[Math.floor(this.backchannelCount / 2) % FILLERS.length];
      turn.filler = filler;
      turn.stream.say(filler);
    }, BACKCHANNEL_AFTER_MS);
  }

  private reportAgentError(err: unknown) {
    console.warn("[interview] interviewer turn failed:", err);
    const now = Date.now();
    if (now - this.lastAgentErrorAt < 20_000) return;
    this.lastAgentErrorAt = now;
    toast.error("Mira didn’t catch that", {
      description: "Try saying it again, or type your answer below.",
    });
  }

  /** Stop the current interviewer turn (text + audio). */
  private interrupt() {
    const t = this.active;
    const wasSpeaking = this.voiceView.speaking;
    if (t) {
      this.active = null;
      if (t.fillerTimer) clearTimeout(t.fillerTimer);
      t.controller.abort();
      t.stream?.cancel();
      if (t.suspended) {
        t.suspended = false;
        t.resume?.(false);
        t.resume = null;
      }
      if (t.held) this.withdraw(t);
      else if (t.entryKey) this.patchLog(t.entryKey, { pending: false, interrupted: t.streaming || wasSpeaking });
    }
    this.voice?.cancelSpeech();
    if (this.snap.phase !== "idle" || this.snap.captionLive) this.set({ phase: "idle", captionLive: false });
  }

  /** a held speculative turn is being dropped: tell the server to forget it if it already finished */
  private withdraw(t: ActiveTurn) {
    t.held = false;
    t.resolveCommit(false);
    if (t.doneIds?.length) {
      void api(`/api/interviews/${this.id}/turn/withdraw`, { body: { ids: t.doneIds } }).catch(() => undefined);
    }
  }

  /** the candidate took the floor before this reply said anything: keep it (buffered) until we know why */
  private suspend(t: ActiveTurn) {
    t.suspended = true;
    t.resumed = new Promise<boolean>((r) => (t.resume = r));
    if (t.fillerTimer) {
      clearTimeout(t.fillerTimer);
      t.fillerTimer = null;
    }
    this.set({ phase: "idle", captionLive: false });
  }

  /** it was only a filler (or noise): the reply goes ahead */
  private resumeSuspended(t: ActiveTurn) {
    if (!t.suspended) return;
    t.suspended = false;
    t.resume?.(true);
    t.resume = null;
    if (this.active !== t || t.controller.signal.aborted) return;
    if (t.buffer) {
      const buffered = t.buffer;
      t.buffer = "";
      t.streaming = true;
      this.lastReplyStartAt = Date.now();
      this.speakDelta(t, buffered);
      this.showInterviewerText(t, t.itemId, true);
    } else {
      this.set({ phase: "waiting", captionLive: false });
    }
  }

  private suspendedTurn(): ActiveTurn | null {
    const t = this.active;
    return t?.suspended ? t : null;
  }

  /** drop queued events the candidate's words make moot (their reply sees the same context) */
  private dropMootEvents() {
    this.queue = this.queue.filter(
      (q) => !SOFT_TRIGGERS.has(q.req.trigger) && !MOOT_AFTER_SPEECH.has(q.req.trigger) && q.req.trigger !== "candidate_spoke",
    );
  }

  /** the candidate's words or actions answer whatever Mira left open */
  private noteCandidateTurn(partial: boolean) {
    const patch: Partial<SessionSnapshot> = {};
    if (this.snap.awaitingCandidate) patch.awaitingCandidate = false;
    if (!partial && this.snap.offerNext) patch.offerNext = false;
    if (Object.keys(patch).length) this.set(patch);
  }

  private sendCandidate(text: string, voice: VoiceMetrics | undefined, typed: boolean, partial = false) {
    if (!this.snap.begun || this.finishStarted) return;
    this.epoch++;
    this.lastActivityAt = Date.now();
    this.interrupt();
    this.dropMootEvents();
    const key = this.key();
    const itemId = this.snap.currentItem?.id ?? null;
    // a salvaged fragment can't answer a yes/no question
    const confirming = partial ? undefined : this.confirmingFor(itemId, true, text);
    if (partial) this.lapsedConfirm = null; // a fragment is still the next turn
    this.noteCandidateTurn(partial);
    this.appendLog({ key, serverId: null, role: "candidate", text, itemId, createdAt: nowIso(), typed });
    this.enqueue(
      {
        trigger: "candidate_spoke",
        itemId,
        utterance: text,
        ...(voice ? { voice } : {}),
        ...(confirming ? { confirming } : {}),
        ...(partial ? { partial: true } : {}),
      },
      key,
    );
  }

  /** words that don't go to Mira (a filler, an "okay" during a countdown): clean up anything started for them */
  private dropUtterance() {
    if (this.active?.held) this.interrupt(); // a speculative reply to the filler itself
    const s = this.suspendedTurn();
    if (s) this.resumeSuspended(s);
  }

  /**
   * "okay, thanks" / "yes, skip it" while a confirmed skip / end counts down, or "okay" / "sure" after Mira's
   * "let's move to the next one" — agreement that needs no reply
   */
  private accepts(text: string): boolean {
    const action = this.commit?.action ?? (this.pendingAdvance ? "next" : null);
    if (!action) return false;
    const reply = classifyConfirmReply(text, action);
    return reply === "yes" || (reply !== "no" && isAckOnly(text));
  }

  /**
   * Words that need no reply of their own: "um" on its own; a filler ("yeah", "mm-hmm") while Mira's reply is
   * still being prepared; agreement with a skip / end / advance that's already under way.
   */
  private ignorable(text: string, partial: boolean): boolean {
    if (isHesitationOnly(text)) return true;
    if (this.suspendedTurn() && isBackchannelOnly(text)) return true;
    return !partial && this.accepts(text);
  }

  /** the words were only agreement with the advance under way: their speech-start doesn't void it */
  private forgiveAck() {
    if (this.pendingAdvance) this.pendingAdvance.epoch = this.epoch;
  }

  /** useVoice → onUtterance (Flux EndOfTurn): commit the speculative reply if it heard the same words */
  onUtterance = (u: FinalUtterance) => {
    let text = u.text.trim();
    if (!text) return;
    const partial = Boolean(u.partial);
    // they trailed off, paused, and went on: one utterance
    const held = this.heldUtt;
    if (held) {
      this.clearHeld();
      text = `${held.text} ${text}`;
    }
    if (this.ignorable(text, partial)) {
      this.dropUtterance();
      this.forgiveAck();
      return;
    }
    // real words: a counting-down skip / end is off, and a reply on hold gives way
    if (this.commit) this.cancelCommit(true);
    if (this.suspendedTurn()) this.interrupt();
    if (!partial && this.voiceView.engine === "deepgram" && looksIncomplete(text)) {
      this.heldUtt = { text, voice: u.voice, timer: setTimeout(() => this.releaseHeld(), INCOMPLETE_HOLD_MS) };
      return;
    }
    this.deliverUtterance(text, u.voice, partial);
  };

  private deliverUtterance(text: string, voice: VoiceMetrics, partial: boolean) {
    const t = this.active;
    if (!partial && t?.held && !t.controller.signal.aborted && sameWords(t.specText, text)) {
      this.commitSpeculative(t, text);
      return;
    }
    this.sendCandidate(text, voice, false, partial);
  }

  /** the pause after a trailing-off utterance passed without more words: it was the whole thing */
  private releaseHeld() {
    const h = this.heldUtt;
    if (!h) return;
    this.clearHeld();
    this.deliverUtterance(h.text, h.voice, false);
    this.pump();
  }

  private clearHeld() {
    if (this.heldUtt?.timer) clearTimeout(this.heldUtt.timer);
    this.heldUtt = null;
  }

  /** useVoice → onEagerUtterance (Flux EagerEndOfTurn): start the reply now, hold it until EndOfTurn */
  onEagerUtterance = (u: FinalUtterance) => {
    let text = u.text.trim();
    if (!text || !this.snap.begun || this.finishStarted) return;
    if (this.heldUtt) text = `${this.heldUtt.text} ${text}`;
    const cur = this.active;
    if (cur && !cur.held) return; // an interviewer turn owns the floor (or waits on this one) — no speculation
    if (cur?.held) this.interrupt();
    if (this.ignorable(text, false)) return; // it won't be sent — nothing to speculate on
    const itemId = this.snap.currentItem?.id ?? null;
    const confirming = this.confirmingFor(itemId, false, text);
    const req: AgentTurnRequest = {
      trigger: "candidate_spoke",
      itemId,
      utterance: text,
      voice: u.voice,
      event: { speculative: true },
      ...(confirming ? { confirming } : {}),
    };
    void this.runTurn({ req, speculative: true }).finally(() => this.pump());
  };

  /** useVoice → onTurnResumed (Flux): the candidate kept going — withdraw the speculative reply */
  onTurnResumed = () => {
    if (this.active?.held) this.interrupt();
  };

  private commitSpeculative(t: ActiveTurn, text: string) {
    this.epoch++;
    this.lastActivityAt = Date.now();
    this.dropMootEvents();
    if (t.confirming && this.snap.pendingConfirm?.id === t.confirming.id) this.clearConfirm();
    // the committed turn is the next candidate turn: a lapsed offer is spent either way
    this.lapsedConfirm = null;
    this.noteCandidateTurn(false);
    const key = this.key();
    this.appendLog({ key, serverId: null, role: "candidate", text, itemId: t.itemId, createdAt: nowIso() });
    t.candidateKey = key;
    t.held = false;
    this.set({ phase: "waiting", captionLive: false });
    if (t.buffer) {
      t.streaming = true;
      this.lastReplyStartAt = Date.now();
      this.speakDelta(t, t.buffer);
      this.showInterviewerText(t, t.itemId, true);
    } else this.armBackchannel(t, text);
    t.resolveCommit(true);
    this.armReplyWatchdog({
      req: { trigger: "candidate_spoke", itemId: t.itemId, utterance: text, ...(t.confirming ? { confirming: t.confirming } : {}) },
      candidateKey: key,
    });
  }

  /** useVoice → onBargeIn (speech is already cancelled) */
  onBargeIn = () => {
    this.lastActivityAt = Date.now();
    this.interrupt();
  };

  /** useVoice → onUserSpeechStart: the candidate took the floor — Mira yields (stops talking / thinking) */
  onUserSpeechStart = () => {
    this.userTalking = true;
    this.epoch++;
    this.lastActivityAt = Date.now();
    if (this.snap.awaitingCandidate) this.set({ awaitingCandidate: false });
    // they went on after trailing off: merge with whatever comes next
    const h = this.heldUtt;
    if (h?.timer) {
      clearTimeout(h.timer);
      h.timer = null;
    }
    const t = this.active;
    if (!t) return;
    if (t.held) {
      if (h) this.interrupt(); // that speculative reply was for the unfinished half
      return;
    }
    if (t.suspended) return;
    // nothing said or audible yet: hold the reply — a filler ("um", "yeah") shouldn't cost it
    if (!t.streaming && !this.voiceView.speaking && t.trigger !== "session_end") this.suspend(t);
    else this.interrupt();
  };

  /** useVoice → onUserSpeechEnd: floor is free again — deferred event turns may run */
  onUserSpeechEnd = () => {
    this.userTalking = false;
    this.lastActivityAt = Date.now();
    // they resumed after trailing off, but nothing usable came through: send what we held
    if (this.heldUtt && !this.heldUtt.timer) this.releaseHeld();
    // the turn produced no words at all (noise): the reply on hold goes ahead
    const s = this.suspendedTurn();
    if (s) this.resumeSuspended(s);
    this.pump();
  };

  /** "Type instead" */
  sendTyped = (text: string) => {
    const t = text.trim();
    if (!t) return;
    if (!this.snap.begun) {
      toast.message("Begin the interview first");
      return;
    }
    if (this.accepts(t)) {
      // "ok" while a skip / end / advance is under way: noted, nothing to answer
      this.appendLog({ key: this.key(), serverId: null, role: "candidate", text: t, itemId: this.getItemId(), createdAt: nowIso(), typed: true });
      return;
    }
    if (this.commit) this.cancelCommit(true);
    this.sendCandidate(t, undefined, true);
  };

  /** Release the mic and silence the interviewer (stop() alone keeps queued speech playing). */
  stopVoice = () => {
    try {
      this.voice?.cancelSpeech();
      this.voice?.stop();
    } catch {}
  };

  toggleMute = () => {
    const v = this.voice;
    if (!v) return;
    if (v.micState === "idle" || v.micState === "error") return;
    v.setMuted(!v.muted);
  };

  /** boosted STT vocabulary for the current question (Flux keyterms); refreshed on every new item */
  private async refreshKeyterms() {
    const itemId = this.snap.currentItem?.id ?? null;
    if (!this.voice || itemId === this.keytermItemId) return;
    this.keytermItemId = itemId;
    try {
      const q = itemId ? `?itemId=${encodeURIComponent(itemId)}` : "";
      const { keyterms } = await api<{ keyterms: string[] }>(`/api/interviews/${this.id}/keyterms${q}`);
      if (this.keytermItemId === itemId) this.voice?.setKeyterms(keyterms);
    } catch {
      this.keytermItemId = null; // retry on the next item change
    }
  }

  /** thinking pauses are normal while explaining or coding: wait longer before calling the turn over */
  private applyTurnThresholds() {
    const kind = this.snap.currentItem?.kind;
    this.voice?.setTurnThresholds(kind === "coding" || kind === "conceptual" ? PATIENT_TURNS : QUICK_TURNS);
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  get resumed() {
    return this.initial.transcript.length > 0;
  }

  /** "Reconnect microphone" (user gesture): re-acquire the mic + speech recognition after it dropped. */
  reconnectMic = async () => {
    const voice = this.voice;
    if (!voice) return;
    try {
      await voice.restart();
      void this.refreshKeyterms();
      toast.success("Microphone reconnected");
    } catch (err) {
      const msg = errorMessage(err).trim().replace(/[.!?…]+$/, "");
      toast.error("Couldn't reconnect the microphone", {
        description: `${msg}. Check that a mic is plugged in and allowed for this site, then try again.`,
      });
    }
  };

  /** The Begin click (user gesture): unlock audio + mic, then greet / resume. */
  begin = async () => {
    if (this.snap.begun || this.snap.starting) return;
    const voice = this.voice;
    this.set({ starting: true });
    // start() must be invoked synchronously inside the click to unlock audio
    const started = voice ? voice.start() : Promise.resolve();
    this.applyTurnThresholds();
    // the clock starts now, not when the session was created (idempotent on the server)
    void api<{ startedAt?: string }>(`/api/interviews/${this.id}/begin`, { method: "POST" })
      .then((r) => {
        if (typeof r?.startedAt === "string" && r.startedAt !== this.snap.startedAt) this.set({ startedAt: r.startedAt });
      })
      .catch(() => undefined);
    // Don't hold the interview hostage to the mic: if the permission prompt is ignored (or the device is slow),
    // start anyway after a few seconds — typing works, and the mic goes live whenever it's granted.
    const outcome = await Promise.race([
      started.then(
        () => "ok" as const,
        (err: unknown) => err,
      ),
      sleep(8_000).then(() => "waiting" as const),
    ]);
    if (outcome === "waiting") {
      toast("Waiting for your microphone", { description: "Allow microphone access in your browser, or type your answers." });
      started.catch((err: unknown) => {
        const msg = errorMessage(err).trim().replace(/[.!?…]+$/, "");
        toast.error("Microphone unavailable", { description: `${msg}. You can type your answers — Mira will still talk to you.` });
      });
    } else if (outcome !== "ok") {
      const msg = errorMessage(outcome).trim().replace(/[.!?…]+$/, "");
      toast.error("Microphone unavailable", {
        description: `${msg}. You can type your answers — Mira will still talk to you.`,
      });
    }
    void this.refreshKeyterms();
    this.lastActivityAt = Date.now();
    this.lastProgressAt = Date.now();
    this.set({ begun: true, starting: false });
    if (this.mounted) this.startTicking();

    const item = this.snap.currentItem;
    if (!this.resumed) {
      this.enqueue({ trigger: "session_start", itemId: item?.id ?? null });
      if (item && item.status === "active") this.enqueue({ trigger: "item_started", itemId: item.id });
      return;
    }
    const last = this.initial.transcript[this.initial.transcript.length - 1];
    const recent = last ? Date.now() - Date.parse(last.createdAt) < 45_000 : false;
    if (item && item.status === "active" && !recent) {
      this.enqueue({ trigger: "item_started", itemId: item.id, event: { resumed: true } });
    }
  };

  private startTicking() {
    if (this.tickTimer != null) return;
    this.tickTimer = window.setInterval(this.tick, 5_000);
  }
  private stopTicking() {
    if (this.tickTimer != null) window.clearInterval(this.tickTimer);
    this.tickTimer = null;
  }

  /**
   * coding_idle / code_progress heuristics. At most one idle nudge per silent stretch: after a nudge, the
   * candidate has to do something (speak, type, edit, run) before another one can fire.
   */
  private tick = () => {
    if (!this.snap.begun || this.finishStarted) return;
    const item = this.snap.currentItem;
    const now = Date.now();
    const pace = this.snap.timed ? PACING.timed : PACING.untimed;
    // Mira is mid-conversation or something is being decided: no nudges
    const busy =
      this.active !== null ||
      this.queue.length > 0 ||
      this.committing ||
      this.commit !== null ||
      this.snap.advancing ||
      this.snap.pendingConfirm !== null ||
      this.heldUtt !== null;
    const nudgeable = this.lastActivityAt > this.lastNudgeAt;
    if (item && item.kind === "conceptual" && item.status === "active") {
      // silent after Mira's question → one gentle nudge
      const quietSince = Math.max(this.lastInterviewerEndAt, this.lastActivityAt);
      if (
        this.lastInterviewerEndAt > 0 &&
        nudgeable &&
        now - quietSince >= pace.conceptualIdleMs &&
        !busy &&
        !this.userTalking &&
        !this.voiceView.speaking &&
        !this.voiceView.interim
      ) {
        this.lastNudgeAt = now;
        this.enqueue({ trigger: "coding_idle", itemId: item.id, event: { kind: "conceptual", idleSec: Math.round((now - quietSince) / 1000) } });
      }
      return;
    }
    if (!item || item.kind !== "coding" || item.status !== "active") return;
    if (this.voiceView.interim) this.lastActivityAt = now;
    if (this.userTalking) this.lastActivityAt = now;
    if (busy || this.voiceView.speaking || this.userTalking) return;

    if (nudgeable && now - this.lastActivityAt >= pace.idleAfterMs) {
      this.lastNudgeAt = now;
      this.enqueue({
        trigger: "coding_idle",
        itemId: item.id,
        event: { idleSec: Math.round((now - this.lastActivityAt) / 1000) },
      });
      return;
    }
    if (this.code && now - this.lastProgressAt >= pace.progressEveryMs) {
      const delta = changedChars(this.lastSnapshotCode, this.code.code);
      if (delta > PROGRESS_MIN_CHARS) {
        this.lastProgressAt = now;
        this.enqueue({ trigger: "code_progress", itemId: item.id, event: { changedChars: delta } });
      }
    }
  };

  /** The editor reports every change (no re-render). */
  setCode = (language: Language, code: string, userEdit: boolean) => {
    const first = this.code === null;
    this.code = { language, code };
    if (first) this.lastSnapshotCode = code;
    if (userEdit) {
      this.lastActivityAt = Date.now();
      this.epoch++;
    }
  };

  noteActivity = () => {
    this.lastActivityAt = Date.now();
  };

  /** Fired once when ≤ 5 minutes remain (also after a reload, unless already sent this tab session). No-op when untimed. */
  timeWarning = (remainingSec: number) => {
    if (!this.snap.timed || this.timeWarned || this.finishStarted || !this.snap.begun) return;
    this.timeWarned = true;
    try {
      if (sessionStorage.getItem(`pm-tw-${this.id}`)) return;
      sessionStorage.setItem(`pm-tw-${this.id}`, "1");
    } catch {}
    const mins = Math.max(1, Math.ceil(remainingSec / 60));
    this.chip(`${mins} minute${mins === 1 ? "" : "s"} left`, "warning", "time");
    this.enqueue({
      trigger: "time_warning",
      itemId: this.snap.currentItem?.id ?? null,
      event: { remainingSec: Math.max(0, Math.round(remainingSec)) },
    });
  };

  // ───────────────────────────── drafts ─────────────────────────────

  saveDraft = (itemId: string, draft: ItemResponse) => {
    this.pendingDraft = { itemId, draft };
    if (draft.kind === "conceptual") {
      if (draft.text.trim()) this.typedAnswers.add(itemId);
      else this.typedAnswers.delete(itemId);
    }
    if (this.draftTimer != null) window.clearTimeout(this.draftTimer);
    this.draftTimer = window.setTimeout(() => void this.flushDraft(), 1_500);
    if (this.snap.draftStatus !== "pending") this.set({ draftStatus: "pending" });
  };

  private cancelDraft(itemId: string) {
    if (this.pendingDraft?.itemId !== itemId) return;
    this.pendingDraft = null;
    if (this.draftTimer != null) window.clearTimeout(this.draftTimer);
    this.draftTimer = null;
    this.set({ draftStatus: "idle" });
  }

  /**
   * Save the pending draft now. Resolves once every save started so far has landed — so a /next that grades the
   * typed answer never overtakes a save the debounce timer already sent (saves run one after another, in order).
   */
  private async flushDraft() {
    if (this.draftTimer != null) window.clearTimeout(this.draftTimer);
    this.draftTimer = null;
    const p = this.pendingDraft;
    if (!p) {
      if (this.draftSaving) await this.draftSaving;
      return;
    }
    this.pendingDraft = null;
    this.set({ draftStatus: "saving" });
    const before = this.draftSaving;
    const run = (async () => {
      if (before) await before;
      try {
        await api(`/api/interviews/${this.id}/draft`, { body: p });
        if (!this.pendingDraft) this.set({ draftStatus: "saved" });
      } catch {
        this.set({ draftStatus: "error" });
      }
    })();
    this.draftSaving = run;
    try {
      await run;
    } finally {
      if (this.draftSaving === run) this.draftSaving = null;
    }
  }

  private onPageHide = () => {
    const p = this.pendingDraft;
    if (!p) return;
    this.pendingDraft = null;
    try {
      void fetch(`/api/interviews/${this.id}/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(p),
        keepalive: true,
      });
    } catch {}
  };

  // ───────────────────────────── proctoring ─────────────────────────────

  reportProctor = (type: ProctorEventType, detail?: string) => {
    void api(`/api/interviews/${this.id}/proctor`, {
      body: { type, itemId: this.getItemId(), ...(detail ? { detail } : {}) },
    }).catch(() => undefined);
  };

  sendFrame = async (frame: string): Promise<ProctorFrameResult | null> => {
    try {
      const res = await api<{ ok: boolean; result?: ProctorFrameResult }>(`/api/interviews/${this.id}/proctor`, {
        body: { frame, itemId: this.getItemId() },
      });
      return res.result ?? null;
    } catch {
      return null;
    }
  };

  // ───────────────────────────── item actions ─────────────────────────────

  run = async (input: { language: Language; code: string; customInput?: string }): Promise<RunResult | null> => {
    const item = this.snap.currentItem;
    if (!item || item.kind !== "coding" || this.snap.running) return null;
    const custom = input.customInput !== undefined;
    this.set({ running: true, awaitingCandidate: false });
    this.lastActivityAt = Date.now();
    try {
      const { result } = await api<{ result: RunResult }>(`/api/interviews/${this.id}/run`, {
        body: {
          itemId: item.id,
          language: input.language,
          code: input.code,
          ...(custom ? { customInput: input.customInput } : {}),
        },
      });
      const c = runChip(result, custom, this.practiceMode);
      this.chip(c.text, c.tone, "run");
      if (!custom) this.enqueue({ trigger: "run_result", itemId: item.id, event: summarizeRun(result, false) });
      return result;
    } catch (err) {
      toast.error(err instanceof ApiError && err.status === 503 ? "Can’t run code right now" : "Couldn't run your code", {
        description: friendlyError(err),
      });
      return null;
    } finally {
      this.set({ running: false });
    }
  };

  submit = async (response: ItemResponse, opts: { silent?: boolean } = {}): Promise<SubmitResponse | null> => {
    const item = this.snap.currentItem;
    if (!item || item.status !== "active" || this.snap.submitting) return null;
    this.set({ submitting: true, awaitingCandidate: false });
    this.lastActivityAt = Date.now();
    this.cancelDraft(item.id);
    try {
      const res = await api<SubmitResponse>(`/api/interviews/${this.id}/submit`, {
        body: { itemId: item.id, response },
      });
      const score = scoreOf(res.evaluation);
      const cur = this.snap.currentItem;
      // practice keeps coding / conceptual items open after a submit (retry, hints, solution); moving on is /next
      const status = this.practiceMode && res.evaluation.kind !== "mcq" ? ("active" as const) : ("submitted" as const);
      const updated: InterviewItemView = {
        ...(cur?.id === item.id ? cur : item),
        status,
        submittedAt: status === "active" ? null : nowIso(),
        evaluation: res.evaluation,
        draft: response,
      };
      this.set({
        currentItem: updated,
        evaluation: res.evaluation,
        isLast: res.isLast && !this.practiceMode,
        theta: res.theta,
        items: this.snap.items.map((i) => (i.id === item.id ? { ...i, status, score } : i)),
        ...(res.practiceStats ? { practiceStats: res.practiceStats } : {}),
        // Mira's last line was about the unanswered question ("take another look…"); she may stay quiet now
        ...(!this.snap.captionLive ? { caption: "" } : {}),
      });
      const c = submitChip(res.evaluation, this.practiceMode);
      this.chip(c.text, c.tone, "submit");
      if (opts.silent) {
        // submitted as part of moving on — no extra "submitted" turn
      } else if (res.evaluation.kind === "mcq") {
        this.enqueue({ trigger: "mcq_answered", itemId: item.id, event: summarizeEvaluation(res.evaluation) });
      } else {
        this.enqueue({ trigger: "submitted", itemId: item.id, event: summarizeEvaluation(res.evaluation) });
      }
      void this.refreshItems();
      return res;
    } catch (err) {
      toast.error("Submission failed", { description: friendlyError(err) });
      return null;
    } finally {
      this.set({ submitting: false });
    }
  };

  private async refreshItems() {
    try {
      const s = await api<InterviewStateView>(`/api/interviews/${this.id}`);
      const serverIds = new Set(s.items.map((i) => i.id));
      const localOnly = this.snap.items.filter((i) => !serverIds.has(i.id));
      this.set({
        items: [...s.items, ...localOnly].sort((a, b) => a.seq - b.seq),
        totalItems: s.totalItems,
        theta: s.theta,
        ...(s.practiceStats ? { practiceStats: s.practiceStats } : {}),
      });
    } catch {
      /* non-critical */
    }
  }

  // ───────────────────────────── practice ─────────────────────────────

  /** Practice: the next hint, or the full solution / model answer (the UI confirms the solution first). */
  reveal = async (what: "hint" | "solution"): Promise<void> => {
    const item = this.snap.currentItem;
    if (!item || !this.practiceMode || this.snap.revealing || this.finishStarted) return;
    this.set({ revealing: true });
    try {
      const body: RevealRequest = { itemId: item.id, what };
      const { assist } = await api<RevealResponse>(`/api/interviews/${this.id}/reveal`, { body });
      const cur = this.snap.currentItem;
      if (cur?.id === item.id) this.set({ currentItem: { ...cur, assist } });
      this.lastActivityAt = Date.now();
      const index = what === "hint" ? Math.max(0, assist.hints.length - 1) : undefined;
      if (what === "hint") this.chip(`Hint ${assist.hints.length} shown`, "neutral", "info");
      else this.chip(item.kind === "conceptual" ? "Model answer shown" : "Solution shown", "neutral", "info");
      if (this.snap.begun) {
        this.enqueue({ trigger: "assist_revealed", itemId: item.id, event: { what, ...(index !== undefined ? { index } : {}) } });
      }
    } catch (err) {
      // 409 = not yet ("Give it a go first — …") / 400 = not for this question: a nudge, not an error
      if (err instanceof ApiError && (err.status === 409 || err.status === 400)) toast.message(err.message);
      else toast.error(what === "hint" ? "Couldn't load a hint" : "Couldn't show the solution", { description: friendlyError(err) });
    } finally {
      this.set({ revealing: false });
    }
  };

  /** Practice: change difficulty / question types / topics — applies from the next question. */
  updatePracticeSettings = async (patch: UpdatePracticeSettingsRequest): Promise<void> => {
    if (!this.practiceMode || this.finishStarted) return;
    try {
      const { settings } = await api<{ settings: PracticeSettings }>(`/api/interviews/${this.id}/settings`, {
        method: "PATCH",
        body: patch,
      });
      const prev = this.snap.practice;
      this.set({ practice: settings });
      this.chip(settingsChip(prev, settings), "neutral", "info");
      if (this.snap.begun) {
        this.enqueue({ trigger: "settings_changed", itemId: this.snap.currentItem?.id ?? null, event: { settings, previous: prev } });
      }
    } catch (err) {
      toast.error("Couldn't update your practice settings", { description: friendlyError(err) });
    }
  };

  // ───────────────────────────── next ─────────────────────────────

  /** "Next question" / "Skip question" (the dialogs already confirmed): move on right away. */
  next = async () => {
    await this.advance({ source: "button" });
  };

  /**
   * POST /next and switch to the new item. `guard` is re-checked after every await before the (irreversible)
   * request goes out. Mira's own advances keep a reply to the candidate that raced the request.
   */
  private async advance(o: { source: CommitSource; guard?: () => boolean }): Promise<void> {
    if (this.snap.advancing || this.finishStarted) return;
    if (o.guard && !o.guard()) return;
    const prev = this.snap.currentItem;
    if (this.snap.isLast || !prev) {
      void this.finish("done");
      return;
    }
    this.set({ advancing: true, awaitingCandidate: false });
    try {
      // the server grades a voiced conceptual answer when it closes the item: give it the latest notes
      if (prev.status === "active" && prev.kind === "conceptual") await this.flushDraft();
      if (this.finishStarted || this.snap.currentItem?.id !== prev.id || (o.guard && !o.guard())) {
        this.set({ advancing: false });
        return;
      }
      // itemId lets the server tell a double click from a real "skip"
      const res = await api<NextResponse>(`/api/interviews/${this.id}/next`, { body: { itemId: prev.id } });
      if (res.practiceStats) this.set({ practiceStats: res.practiceStats });
      if (res.done || !res.item) {
        this.set({ advancing: false });
        void this.finish("done");
        return;
      }
      const item = res.item;
      const keepReplies = o.source === "agent";
      if (!keepReplies || this.active?.trigger !== "candidate_spoke") this.interrupt();
      this.queue = keepReplies ? this.queue.filter((q) => q.req.trigger === "candidate_spoke") : [];
      this.resetItemState(item.id);
      const closed = prev.status === "active" && prev.id !== item.id ? prev : null;
      // a conceptual answer that was talked through gets graded on /next; everything else left open is skipped
      const answered =
        closed != null &&
        (closed.evaluation != null ||
          (closed.kind === "conceptual" &&
            (this.typedAnswers.has(closed.id) || this.snap.log.some((e) => e.role === "candidate" && e.itemId === closed.id))));
      const exists = this.snap.items.some((i) => i.id === item.id);
      const row = {
        id: item.id,
        seq: item.seq,
        kind: item.kind,
        title: item.content.title,
        status: item.status,
        score: null,
      };
      const items = (exists ? this.snap.items.map((i) => (i.id === item.id ? row : i)) : [...this.snap.items, row]).map((i) =>
        i.id === closed?.id ? { ...i, status: answered ? ("submitted" as const) : ("skipped" as const) } : i,
      );
      this.set({
        currentItem: item,
        evaluation: item.evaluation,
        isLast: isLastSeq(item.seq, this.snap.totalItems, this.practiceMode),
        items,
        advancing: false,
        draftStatus: "idle",
      });
      if (answered) void this.refreshItems();
      void this.refreshKeyterms();
      this.applyTurnThresholds();
      this.chip(`Question ${item.seq} · ${KIND_META[item.kind].label}`, "neutral", "item");
      if (item.status === "active") this.enqueue({ trigger: "item_started", itemId: item.id });
    } catch (err) {
      this.set({ advancing: false });
      toast.error("Couldn't load the next question", { description: friendlyError(err) });
    }
  }

  /** everything scoped to the previous question goes */
  private resetItemState(itemId: string) {
    this.clearConfirm();
    if (this.commit && this.commit.itemId !== itemId) this.cancelCommit(false);
    if (this.snap.offerNext) this.set({ offerNext: false });
    this.code = null;
    this.lastSnapshotCode = "";
    this.lastActivityAt = Date.now();
    this.lastProgressAt = Date.now();
  }

  // ───────────────────────────── finish ─────────────────────────────

  /**
   * Wrap up (farewell turn → /finish → report). "time" is ignored in untimed practice and waits up to 10 s
   * for the candidate to finish their sentence.
   */
  finish = async (reason: FinishReason) => {
    if (this.finishStarted) return;
    if (reason === "time") {
      if (!this.snap.timed || this.timeUpWaiting) return;
      this.timeUpWaiting = true;
      try {
        await waitFor(() => !this.userTalking && !this.voiceView.interim && this.heldUtt === null, TIME_UP_WAIT_MS);
      } finally {
        this.timeUpWaiting = false;
      }
      if (this.finishStarted) return;
    }
    this.finishStarted = true;
    this.stopTicking();
    this.clearConfirm();
    this.cancelCommit(false);
    this.clearHeld();
    this.set({ finish: { phase: "farewell", reason, error: null }, offerNext: false, awaitingCandidate: false });
    await this.flushDraft();

    this.interrupt();
    this.queue = [];
    if (this.snap.begun && this.voice) {
      const skip = new Promise<void>((resolve) => {
        this.skipFarewell = resolve;
      });
      const farewell = this.runTurn({
        req: { trigger: "session_end", itemId: this.snap.currentItem?.id ?? null, event: { reason } },
      });
      await Promise.race([farewell, sleep(FAREWELL_MAX_MS), skip]);
      this.skipFarewell = null;
      this.interrupt();
    }
    this.stopVoice();
    await this.completeFinish();
  };

  /** "Skip" on the farewell screen */
  skipFarewellNow = () => {
    this.skipFarewell?.();
  };

  retryFinish = () => {
    void this.completeFinish();
  };

  private async completeFinish() {
    const reason = this.snap.finish?.reason ?? "user";
    this.set({ finish: { phase: "report", reason, error: null } });
    const started = Date.now();
    try {
      await api(`/api/interviews/${this.id}/finish`, { method: "POST" });
      const wait = REPORT_MIN_MS - (Date.now() - started);
      if (wait > 0) await sleep(wait);
      this.set({ finish: { phase: "done", reason, error: null } });
      this.navigate(`/report/${this.id}`);
    } catch (err) {
      this.set({ finish: { phase: "error", reason, error: friendlyError(err) } });
    }
  }
}
