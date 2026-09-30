import type { VoiceMetrics } from "@/lib/types";

export type MicState = "idle" | "requesting" | "connecting" | "listening" | "muted" | "error";
export type VoiceEngine = "deepgram" | "browser" | "none";

export interface FinalUtterance {
  text: string;
  voice: VoiceMetrics;
  /** salvaged from a turn that never finished (reconnect / stalled stream) — reply to it, never act on it */
  partial?: boolean;
}

/** Flux end-of-turn tuning (sent in a Configure; the relay clamps the values) */
export interface TurnThresholds {
  /** confidence needed to end the turn (Flux default 0.7; higher = more patient with thinking pauses) */
  eotThreshold: number;
  /** silence that ends a turn regardless of confidence */
  eotTimeoutMs: number;
}

export interface UseVoiceOptions {
  /** Capabilities.deepgram — use Deepgram STT/TTS when true, browser Web Speech API otherwise */
  deepgram: boolean;
  /** once per completed candidate utterance (after endpointing) */
  onUtterance: (u: FinalUtterance) => void;
  /** candidate started talking over the interviewer; speech is already cancelled when this fires */
  onBargeIn?: () => void;
  /** a (non-echo) candidate turn started — Flux StartOfTurn / first browser interim */
  onUserSpeechStart?: () => void;
  /** the candidate's turn ended (fires after onUtterance, or alone when the turn produced no text) */
  onUserSpeechEnd?: () => void;
  /** Flux EagerEndOfTurn: the turn is probably over — safe to start the reply speculatively */
  onEagerUtterance?: (u: FinalUtterance) => void;
  /** Flux TurnResumed: the candidate kept talking — withdraw the speculative reply */
  onTurnResumed?: () => void;
}

export interface SpeechStream {
  push(delta: string): void;
  /** speak `text` right away as its own unit (e.g. a short backchannel) ahead of later pushes */
  say?(text: string): void;
  /** resolves when everything pushed so far has been spoken (or cancelled) */
  end(): Promise<void>;
  cancel(): void;
}

export interface VoiceController {
  engine: VoiceEngine;
  micState: MicState;
  error: string | null;
  /** live partial transcript of the current candidate utterance ("" when silent) */
  interim: string;
  /** 0..1 smoothed mic level / interviewer output level (visualizers, orb) */
  inputLevel: number;
  outputLevel: number;
  /** interviewer audio is playing */
  speaking: boolean;
  muted: boolean;
  /** call from a user gesture the first time: unlocks audio, asks mic permission, connects STT */
  start(): Promise<void>;
  /** releases the mic, STT sockets/recognition and the mic audio graph (interviewer speech keeps playing — call cancelSpeech() to silence it) */
  stop(): void;
  /** re-acquire the mic and reconnect speech recognition (manual "Reconnect"; call from a click) */
  restart(): Promise<void>;
  setMuted(muted: boolean): void;
  /** speak full text (queued) */
  speak(text: string): Promise<void>;
  /** streamed speech: push LLM deltas, each sentence is spoken as soon as it completes */
  createSpeechStream(): SpeechStream;
  /** stop interviewer audio immediately and clear the queue */
  cancelSpeech(): void;
  /** non-reactive 0..1 volume getters for rAF/WebGL visuals (the Orb) — no React re-renders */
  getInputVolume(): number;
  getOutputVolume(): number;
  /** true while the candidate is mid-turn (Flux StartOfTurn → EndOfTurn) */
  userSpeaking: boolean;
  /** boosted STT vocabulary for the current question (Flux keyterm prompting; replaces the list) */
  setKeyterms(keyterms: string[]): void;
  /** end-of-turn patience for the current question (Flux only; kept across reconnects) */
  setTurnThresholds(t: TurnThresholds): void;
}

/** internal: one recognized word with timings in seconds (engine clock) */
export interface SttWord {
  word: string;
  punctuated: string;
  start: number;
  end: number;
  confidence: number;
}

export interface SttResult {
  text: string;
  words: SttWord[];
  isFinal: boolean;
  /** end of an utterance per the engine's endpointing */
  speechFinal: boolean;
}

export interface SttCallbacks {
  onResult(r: SttResult): void;
  onUtteranceEnd(): void;
  onSpeechStarted(): void;
  /** Flux conversational turn events (deepgram engine) */
  onTurn?(ev: FluxTurnEvent): void;
  /** transient connection state (reconnecting / back to listening) */
  onConnection(state: "connecting" | "listening"): void;
  /** unrecoverable; `fallback` = the browser engine may work instead */
  onFatal(message: string, fallback: boolean): void;
}

export interface SttEngine {
  readonly kind: "deepgram" | "browser";
  setKeyterms?(keyterms: string[]): void;
  setTurnThresholds?(t: TurnThresholds): void;
  /** resolves once audio is flowing to the recognizer */
  start(stream: MediaStream): Promise<void>;
  setMuted(muted: boolean): void;
  stop(): void;
}

export type FluxEvent = "StartOfTurn" | "Update" | "EagerEndOfTurn" | "TurnResumed" | "EndOfTurn";

export interface FluxTurnEvent {
  event: FluxEvent;
  turnIndex: number;
  transcript: string;
  /** word timings in seconds on the stream clock */
  words: SttWord[];
  /** performance.now() of stream time 0 (maps word timings to wall time for pitch windows) */
  clockOrigin: number;
  endOfTurnConfidence: number;
}
