"use client";
import { AudioEngine, levelOf, rms } from "./audio";
import { computeVoiceMetrics, detectPitch, PitchTrack } from "./metrics";
import { SpeechRouter } from "./speech";
import { BrowserStt } from "./stt-browser";
import { FluxStt } from "./stt-flux";
import { BACKCHANNEL, echoMatch, looksIncomplete, normalizeComplexityText } from "./text";
import type {
  FinalUtterance,
  FluxTurnEvent,
  MicState,
  SpeechStream,
  SttCallbacks,
  SttEngine,
  SttResult,
  SttWord,
  TurnThresholds,
  UseVoiceOptions,
  VoiceEngine,
} from "./types";

export interface VoiceState {
  engine: VoiceEngine;
  micState: MicState;
  error: string | null;
  interim: string;
  inputLevel: number;
  outputLevel: number;
  speaking: boolean;
  muted: boolean;
  userSpeaking: boolean;
}

/** after playback ends, late STT results may still be echo */
const ECHO_TAIL_MS = 1500;
/** window of interviewer text considered for echo matching */
const ECHO_TEXT_MS = 8000;
const LEVEL_EMIT_MS = 50;
const PITCH_HOP_MS = 50;
/** an unconfirmed possible barge-in keeps Mira ducked at most this long */
const DUCK_MAX_MS = 1500;
const DUCK_LEVEL = 0.3;

/** STT word confidence below this is treated as noise, not speech */
const MIN_WORD_CONFIDENCE = 0.55;

/**
 * Words the STT is reasonably sure the candidate actually said. Turn-taking is decided from these
 * (never from raw mic energy), so background noise can't mute Mira or cut her off.
 */
function spokenWords(transcript: string, words: SttWord[]): string[] {
  const src = words.length
    ? words.filter((w) => w.confidence >= MIN_WORD_CONFIDENCE).map((w) => w.word)
    : transcript.split(/\s+/);
  return src.map((w) => w.toLowerCase().replace(/[^a-z0-9']/g, "")).filter((w) => w.length > 0);
}

/** enough real words to take the floor from Mira: two or more, or one that isn't a backchannel */
function claimsFloor(words: string[]): boolean {
  if (words.length >= 2) return true;
  return words.length === 1 && !BACKCHANNEL.has(words[0]) && words[0].length >= 3;
}

type TurnKind = "pending" | "real" | "echo";
interface FluxTurn {
  index: number;
  kind: TurnKind;
  transcript: string;
  words: SttWord[];
  clockOrigin: number;
  eagerText: string | null;
  lastEventAt: number;
  /**
   * began while Mira was audible (or within the echo tail): her voice leaking back through the speakers keeps
   * being tested for until EndOfTurn — late STT results often arrive after the tail has passed
   */
  startedDuringPlayback: boolean;
}

/**
 * Imperative core behind `useVoice`. Deepgram engine: Flux turn events drive everything — StartOfTurn
 * (non-echo) = the candidate took the floor → Mira stops instantly (TTS Clear) → EndOfTurn = utterance.
 * Browser engine: SpeechRecognition results + a small endpointing assembler. React only sees VoiceState.
 */
export class VoiceSession {
  private audio = new AudioEngine();
  private speech: SpeechRouter;
  private stt: SttEngine | null = null;
  private media: MediaStream | null = null;
  private startPromise: Promise<void> | null = null;
  private generation = 0;
  private state: VoiceState;
  private destroyed = false;
  private keyterms: string[] = [];
  private thresholds: TurnThresholds | null = null;
  private everListened = false;

  // Flux turn state
  private turn: FluxTurn | null = null;
  private turnWatchdog: ReturnType<typeof setTimeout> | null = null;

  // browser-engine utterance assembly
  private segments: { text: string; words: SttWord[] }[] = [];
  private interimText = "";
  private lastWordAt = 0;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private holdDue = 0;
  private watchdog: ReturnType<typeof setTimeout> | null = null;
  private flushOnFinal = false;
  private browserTalking = false;

  // mic recovery (device switch, Bluetooth profile change, USB replug, …)
  private recovering = false;

  // echo / barge-in
  private bargedIn = false;
  private echoRatio = 1;
  private echoLearnMs = 0;
  private hotMs = 0;
  private lastSpeechActivity = 0;
  private duckedAt = 0;

  // levels & pitch
  private raf: number | null = null;
  private lastTick = 0;
  private lastEmit = 0;
  private lastPitchAt = 0;
  private lastVoiced = false;
  private inLevel = 0;
  private outLevel = 0;
  private outRmsSmooth = 0;
  private noiseFloor = 0.01;
  private pitch = new PitchTrack();

  constructor(
    private opts: () => UseVoiceOptions,
    private emit: (patch: Partial<VoiceState>) => void,
  ) {
    this.state = {
      engine: detectEngine(opts().deepgram),
      micState: "idle",
      error: null,
      interim: "",
      inputLevel: 0,
      outputLevel: 0,
      speaking: false,
      muted: false,
      userSpeaking: false,
    };
    this.speech = new SpeechRouter(this.audio, () => this.ttsMode(), {
      onSpeaking: (speaking) => {
        this.set({ speaking });
        if (speaking) this.ensureLoop();
      },
      onPlaybackStart: () => {
        this.bargedIn = false;
        this.hotMs = 0;
      },
    });
    this.emit({ engine: this.state.engine });
  }

  // ───────────────────────────── public API ─────────────────────────────

  start(): Promise<void> {
    if (this.startPromise) return this.startPromise;
    // synchronous part — must run inside the user gesture
    this.audio.ensure();
    this.speech.unlock();
    this.speech.connect();
    const gen = ++this.generation;
    this.startPromise = this.doStart(gen).catch((err: unknown) => {
      if (gen === this.generation) this.startPromise = null;
      throw err;
    });
    return this.startPromise;
  }

  stop(): void {
    // release the floor so the room's turn-taking doesn't wait for a turn that will never end
    if (this.turn?.kind === "real" || this.browserTalking) this.call(() => this.opts().onUserSpeechEnd?.());
    this.generation++;
    this.startPromise = null;
    this.stt?.stop();
    this.stt = null;
    this.media?.getTracks().forEach((t) => t.stop());
    this.media = null;
    this.audio.detachMic();
    this.clearTimers();
    this.segments = [];
    this.interimText = "";
    this.turn = null;
    this.browserTalking = false;
    this.pitch.clear();
    this.inLevel = 0;
    this.set({ micState: "idle", interim: "", inputLevel: 0, userSpeaking: false });
  }

  /**
   * Tear down and re-acquire the mic + speech recognition (keeps interviewer speech untouched).
   * Safe to call from a click (manual "Reconnect") or automatically after the mic dropped.
   */
  async restart(): Promise<void> {
    this.stop();
    await this.start();
  }

  destroy(): void {
    this.destroyed = true;
    this.stop();
    this.speech.close();
    if (this.raf != null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.audio.close();
  }

  setMuted(muted: boolean): void {
    if (this.state.muted === muted) return;
    this.set({ muted });
    this.media?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.stt?.setMuted(muted);
    const active = this.state.micState === "listening" || this.state.micState === "muted";
    if (active) this.set({ micState: muted ? "muted" : "listening" });
    if (muted && this.state.engine === "browser") {
      this.flushOnFinal = true;
      this.interimText = "";
      setTimeout(() => {
        if (this.state.muted) this.flushUtterance();
      }, 1500);
    }
    // Flux: silence keeps streaming, so an open turn ends naturally with EndOfTurn
  }

  setKeyterms(keyterms: string[]): void {
    this.keyterms = keyterms;
    this.stt?.setKeyterms?.(keyterms);
  }

  setTurnThresholds(t: TurnThresholds): void {
    this.thresholds = t;
    this.stt?.setTurnThresholds?.(t);
  }

  speak(text: string): Promise<void> {
    this.audio.ensure();
    return this.speech.speak(text);
  }

  createSpeechStream(): SpeechStream {
    this.audio.ensure();
    return this.speech.createStream();
  }

  cancelSpeech(): void {
    this.speech.cancelAll();
    this.unduck();
  }

  getInputVolume = (): number => this.inLevel;
  getOutputVolume = (): number => this.outLevel;

  // ───────────────────────────── startup ─────────────────────────────

  private async doStart(gen: number): Promise<void> {
    const engine = detectEngine(this.opts().deepgram);
    this.set({ engine, error: null });
    if (engine === "none") {
      const msg = "Voice input isn't supported in this browser. You can type your answers instead.";
      this.set({ micState: "error", error: msg });
      throw new Error(msg);
    }

    this.set({ micState: "requesting" });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch (err) {
      const msg = micErrorMessage(err);
      if (gen === this.generation) this.set({ micState: "error", error: msg });
      throw new Error(msg);
    }
    if (gen !== this.generation || this.destroyed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.media = stream;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !this.state.muted;
      t.onended = () => {
        if (this.media === stream) void this.recover("The microphone was disconnected.");
      };
    });
    this.audio.attachMic(stream);
    this.ensureLoop();

    this.set({ micState: "connecting" });
    try {
      await this.startEngine(engine, stream, gen);
    } catch (err) {
      if (gen !== this.generation) return;
      if (engine === "deepgram" && BrowserStt.supported()) {
        console.warn("[voice] Deepgram STT unavailable, falling back to browser speech recognition:", err);
        this.set({ engine: "browser" });
        await this.startEngine("browser", stream, gen);
      } else {
        const msg = err instanceof Error ? err.message : "Couldn't start speech recognition";
        this.fail(msg);
        throw new Error(msg);
      }
    }
    if (gen !== this.generation) return;
    this.set({ micState: this.state.muted ? "muted" : "listening" });
  }

  private async startEngine(engine: "deepgram" | "browser", stream: MediaStream, gen: number): Promise<void> {
    const cb: SttCallbacks = {
      onResult: (r: SttResult) => {
        if (gen === this.generation) this.handleResult(r);
      },
      onUtteranceEnd: () => {
        if (gen === this.generation) this.handleUtteranceEnd();
      },
      onSpeechStarted: () => {
        if (gen === this.generation) this.handleSpeechStarted();
      },
      onTurn: (ev: FluxTurnEvent) => {
        if (gen === this.generation) this.handleTurn(ev);
      },
      onConnection: (s: "connecting" | "listening") => {
        if (gen !== this.generation || this.state.micState === "error") return;
        if (s === "connecting") this.abandonTurn();
        this.set({ micState: s === "listening" ? (this.state.muted ? "muted" : "listening") : "connecting" });
      },
      onFatal: (message: string, fallback: boolean) => {
        if (gen !== this.generation) return;
        if (fallback && engine === "deepgram" && BrowserStt.supported()) {
          if (!this.everListened) return; // start() handles the first-connect fallback
          console.warn("[voice] Deepgram STT failed, switching to browser speech recognition:", message);
          this.abandonTurn();
          this.stt?.stop();
          this.set({ engine: "browser" });
          void this.startEngine("browser", stream, gen).then(
            () => this.set({ micState: this.state.muted ? "muted" : "listening" }),
            (e: unknown) => this.fail(e instanceof Error ? e.message : message),
          );
          return;
        }
        if (this.everListened) void this.recover(message);
        else this.fail(message);
      },
    };
    this.stt?.stop();
    const stt: SttEngine = engine === "deepgram" ? new FluxStt(this.audio, cb) : new BrowserStt(cb);
    this.stt = stt;
    if (this.keyterms.length) stt.setKeyterms?.(this.keyterms);
    if (this.thresholds) stt.setTurnThresholds?.(this.thresholds);
    await stt.start(stream);
    if (this.state.muted) stt.setMuted(true);
    this.everListened = true;
  }

  /**
   * The mic or the STT stream dropped mid-session: re-acquire automatically (the default device may have
   * changed — e.g. a Bluetooth headset switching profile) with a few backed-off retries, then give up
   * with an error the UI offers a Reconnect button for.
   */
  private async recover(reason: string): Promise<void> {
    if (this.recovering || this.destroyed) return;
    this.recovering = true;
    try {
      for (let attempt = 0; attempt < 4 && !this.destroyed; attempt++) {
        this.stop();
        this.set({ micState: "connecting", error: null });
        await new Promise((r) => setTimeout(r, attempt === 0 ? 400 : 1500 * attempt));
        if (this.destroyed) return;
        try {
          await this.start();
          console.info(`[voice] microphone reconnected (${reason})`);
          return;
        } catch {
          /* retry */
        }
      }
      this.fail(`${reason.replace(/[.!?\s]+$/, "")} and couldn't be reconnected automatically`);
    } finally {
      this.recovering = false;
    }
  }

  private fail(message: string): void {
    this.abandonTurn();
    this.stt?.stop();
    this.stt = null;
    this.set({ micState: "error", error: message, interim: "", userSpeaking: false });
  }

  // ───────────────────────────── Flux turns ─────────────────────────────

  private handleTurn(ev: FluxTurnEvent): void {
    const now = performance.now();
    let t = this.turn;
    if (!t || t.index !== ev.turnIndex) {
      // StartOfTurn — or a turn we joined late (after a reconnect)
      if (t && t.kind === "real") this.endRealTurn(t, false);
      const audible = this.speech.isPlaying() || this.speech.speaking || now - this.speech.lastEndedAt < ECHO_TAIL_MS;
      t = {
        index: ev.turnIndex,
        kind: "pending",
        transcript: "",
        words: [],
        clockOrigin: ev.clockOrigin,
        eagerText: null,
        lastEventAt: now,
        startedDuringPlayback: audible,
      };
      this.turn = t;
    }
    t.lastEventAt = now;
    if (ev.transcript) {
      t.transcript = ev.transcript;
      t.words = ev.words;
    }
    this.armTurnWatchdog();

    if (t.kind === "pending") this.classify(t, ev.event === "EndOfTurn");

    if (ev.event === "EndOfTurn") {
      if (t.kind === "real") this.endRealTurn(t, true);
      this.turn = null;
      this.clearTurnWatchdog();
      this.unduck();
      return;
    }
    if (t.kind !== "real") return;

    this.set({ interim: normalizeComplexityText(t.transcript) });
    if (ev.event === "EagerEndOfTurn" && t.transcript) {
      t.eagerText = t.transcript;
      this.call(() => this.opts().onEagerUtterance?.(this.utteranceOf(t)));
    } else if (ev.event === "TurnResumed" && t.eagerText) {
      t.eagerText = null;
      this.call(() => this.opts().onTurnResumed?.());
    }
  }

  /**
   * Is this turn the candidate, or Mira's own voice leaking from the speakers into the mic?
   * Real if its words don't match what Mira is saying (or the mic is loud & voiced well above the
   * learned echo level); echo if they clearly match; otherwise wait for more words while Mira is ducked.
   * Turns that began while she was audible stay under test until EndOfTurn, even after playback + tail.
   */
  private classify(t: FluxTurn, final: boolean): void {
    const playing = this.speech.isPlaying() || this.speech.speaking;
    const tail = performance.now() - this.speech.lastEndedAt < ECHO_TAIL_MS;
    const words = spokenWords(t.transcript, t.words);
    // Nothing the STT is confident about yet (silence, hiss, a stray "."): no decision, Mira carries on.
    if (words.length === 0) return;
    if (this.bargedIn || (!playing && !tail && !t.startedDuringPlayback)) {
      // Mira is quiet (and was when this turn began): any confident word starts the candidate's turn
      return this.becomeReal(t);
    }
    // Mira is speaking (or just stopped): is this her own voice coming back through the mic?
    const m = echoMatch(t.transcript, this.speech.recentText(ECHO_TEXT_MS));
    // echo reproduces Mira's word order; common words alone ("you", "hear", "me") prove nothing
    const clearEcho = m.tokens >= 3 && m.bigramMatched >= 2 && m.bigramFraction >= 0.5;
    // a two-word fragment that is exactly one of her word pairs ("next one", "move on"): echo if the turn ends there
    const pairEcho = m.tokens === 2 && m.bigramMatched === 1;
    if (clearEcho || (final && pairEcho)) {
      t.kind = "echo";
      return;
    }
    if (!playing) {
      // she already stopped: a fragment that only repeats her words waits for more (or for EndOfTurn)…
      if (!final && (pairEcho || (m.tokens === 1 && m.fraction === 1))) return;
      // …anything else is the candidate
      return this.becomeReal(t);
    }
    // She is talking: only a real attempt to speak interrupts her — not "mm-hmm", not one noisy word.
    const novel = m.tokens >= 3 ? m.bigramFraction < 0.34 : m.fraction < 0.5;
    if (novel && claimsFloor(words)) return this.becomeReal(t);
    if (final && claimsFloor(words)) return this.becomeReal(t);
    // otherwise keep listening; more words (or EndOfTurn) will decide
  }

  private becomeReal(t: FluxTurn): void {
    t.kind = "real";
    this.lastSpeechActivity = performance.now();
    if (this.speech.isPlaying() || this.speech.speaking) {
      // barge-in: Mira stops mid-word (local audio + Deepgram's queue), the room aborts her turn
      this.speech.cancelAll();
      this.bargedIn = true;
      this.call(() => this.opts().onBargeIn?.());
    }
    this.unduck();
    this.set({ userSpeaking: true, interim: normalizeComplexityText(t.transcript) });
    this.call(() => this.opts().onUserSpeechStart?.());
  }

  private endRealTurn(t: FluxTurn, emit: boolean, partial = false): void {
    const u = this.utteranceOf(t);
    if (partial) u.partial = true;
    this.set({ interim: "", userSpeaking: false });
    // a turn with no confident words (noise transcribed as "." / a stray syllable) is not an utterance
    if (emit && u.text && spokenWords(t.transcript, t.words).length > 0) this.call(() => this.opts().onUtterance(u));
    this.call(() => this.opts().onUserSpeechEnd?.());
  }

  /**
   * connection trouble mid-turn: hand over what we have rather than losing it — marked partial, so the
   * interviewer replies to it but never treats it as a decision ("skip", "I'm done")
   */
  private abandonTurn(): void {
    const t = this.turn;
    this.turn = null;
    this.clearTurnWatchdog();
    if (t?.kind === "real") this.endRealTurn(t, Boolean(t.transcript), true);
    if (this.browserTalking) this.flushUtterance(true);
  }

  private armTurnWatchdog(): void {
    this.clearTurnWatchdog();
    this.turnWatchdog = setTimeout(() => {
      // Flux always closes a turn (eot_timeout); this only guards against a stalled stream
      if (this.turn) this.abandonTurn();
      this.unduck();
    }, 9000);
  }

  private clearTurnWatchdog(): void {
    if (this.turnWatchdog) clearTimeout(this.turnWatchdog);
    this.turnWatchdog = null;
  }

  private utteranceOf(t: FluxTurn): FinalUtterance {
    const text = normalizeComplexityText(t.transcript.trim());
    const w = t.words;
    let pitch: number[] = [];
    if (w.length) {
      const t0 = t.clockOrigin + w[0].start * 1000 - 150;
      const t1 = t.clockOrigin + w[w.length - 1].end * 1000 + 150;
      pitch = this.pitch.between(t0, t1);
    }
    return { text, voice: computeVoiceMetrics({ words: w, text, pitch }) };
  }

  private duck(): void {
    if (this.duckedAt) return;
    this.duckedAt = performance.now();
    this.audio.duck(DUCK_LEVEL);
  }

  private unduck(): void {
    if (!this.duckedAt) return;
    this.duckedAt = 0;
    this.audio.duck(1);
  }

  // ───────────────────────────── browser engine: results → utterances ─────────────────────────────

  private handleResult(r: SttResult): void {
    if (this.state.muted && !this.flushOnFinal) return;
    const text = r.text.trim();
    if (!text) {
      if (r.isFinal && r.speechFinal) this.onEndpoint();
      return;
    }
    if (this.echoGate(text) === "drop") {
      if (r.isFinal && r.speechFinal) this.onEndpoint();
      return;
    }
    this.lastSpeechActivity = performance.now();
    if (!this.browserTalking) {
      this.browserTalking = true;
      this.set({ userSpeaking: true });
      this.call(() => this.opts().onUserSpeechStart?.());
    }
    if (r.isFinal) {
      this.segments.push({ text, words: r.words });
      this.interimText = "";
      this.lastWordAt = performance.now();
      if (r.speechFinal) this.onEndpoint();
      else this.cancelHold();
    } else {
      this.interimText = text;
      this.cancelHold();
    }
    this.set({ interim: normalizeComplexityText(this.currentInterim()) });
    this.armWatchdog();
  }

  private handleUtteranceEnd(): void {
    if (!this.segments.length) return;
    this.scheduleEmit(looksIncomplete(this.pendingText()) ? 900 : 0);
  }

  private handleSpeechStarted(): void {
    if (this.holdTimer) this.scheduleEmit(Math.max(this.holdDue - performance.now(), 0) + 500, true);
  }

  private onEndpoint(): void {
    if (!this.segments.length) return;
    if (this.flushOnFinal) return this.scheduleEmit(0);
    const text = this.pendingText();
    this.scheduleEmit(/\?\s*$/.test(text) ? 200 : looksIncomplete(text) ? 1400 : 400);
  }

  private scheduleEmit(ms: number, force = false): void {
    const due = performance.now() + ms;
    if (this.holdTimer && !force && due >= this.holdDue) return;
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdDue = due;
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      this.flushUtterance();
    }, ms);
  }

  private cancelHold(): void {
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  private armWatchdog(): void {
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => {
      this.watchdog = null;
      if (this.segments.length && !this.holdTimer) this.flushUtterance();
      else if (!this.segments.length && this.interimText) {
        this.interimText = "";
        this.set({ interim: "" });
        this.endBrowserTalk();
      }
    }, 3000);
  }

  private pendingText(): string {
    return this.segments
      .map((s) => s.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private currentInterim(): string {
    return [this.pendingText(), this.interimText].filter(Boolean).join(" ");
  }

  private flushUtterance(partial = false): void {
    this.cancelHold();
    this.flushOnFinal = false;
    const text = normalizeComplexityText(this.pendingText());
    const words = this.segments.flatMap((s) => s.words);
    this.segments = [];
    this.set({ interim: normalizeComplexityText(this.interimText) });
    if (text) {
      const span = words.length ? Math.max(0.3, words[words.length - 1].end - words[0].start) : text.split(/\s+/).length / 2.5;
      const t1 = this.lastWordAt || performance.now();
      const voice = computeVoiceMetrics({ words, text, pitch: this.pitch.between(t1 - span * 1000 - 1500, t1) });
      this.call(() => this.opts().onUtterance({ text, voice, ...(partial ? { partial: true } : {}) }));
    }
    if (!this.interimText) this.endBrowserTalk();
  }

  private endBrowserTalk(): void {
    if (!this.browserTalking) return;
    this.browserTalking = false;
    this.set({ userSpeaking: false });
    this.call(() => this.opts().onUserSpeechEnd?.());
  }

  private echoGate(text: string): "pass" | "drop" {
    const playing = this.speech.isPlaying();
    const tail = performance.now() - this.speech.lastEndedAt < ECHO_TAIL_MS;
    if (this.bargedIn || (!playing && !tail)) return "pass";
    const m = echoMatch(text, this.speech.recentText(ECHO_TEXT_MS));
    const clearEcho = m.tokens >= 3 && m.bigramMatched >= 2 && m.bigramFraction >= 0.5;
    if (playing) {
      if (m.tokens >= 3 && !clearEcho && m.bigramFraction < 0.34) {
        this.speech.cancelAll();
        this.bargedIn = true;
        this.call(() => this.opts().onBargeIn?.());
        return "pass";
      }
      return "drop";
    }
    return clearEcho && m.bigramFraction >= 0.6 ? "drop" : "pass";
  }

  // ───────────────────────────── levels, pitch, energy (rAF) ─────────────────────────────

  private ensureLoop(): void {
    if (this.raf != null || this.destroyed || typeof requestAnimationFrame === "undefined") return;
    this.lastTick = performance.now();
    const tick = () => {
      this.raf = null;
      if (this.destroyed) return;
      const now = performance.now();
      const dt = Math.min(200, now - this.lastTick);
      this.lastTick = now;
      this.sample(now, dt);
      const active = this.media != null || this.speech.isPlaying() || this.inLevel > 0.01 || this.outLevel > 0.01;
      if (active) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private sample(now: number, dt: number): void {
    const playing = this.speech.isPlaying();
    // interviewer output level (speechSynthesis has no analyser tap → gentle synthetic motion)
    let outRms = this.audio.outputRms();
    if (this.speech.speaking && outRms < 0.001) outRms = 0.04 + 0.03 * Math.abs(Math.sin(now / 90));
    this.outRmsSmooth = this.outRmsSmooth * 0.8 + outRms * 0.2;
    const outTarget = levelOf(outRms);
    this.outLevel += (outTarget - this.outLevel) * (outTarget > this.outLevel ? 0.5 : 0.15);

    let inRms = 0;
    const frame = !this.state.muted ? this.audio.micFrame() : null;
    if (frame) {
      inRms = rms(frame);
      if (!playing) this.noiseFloor = inRms < this.noiseFloor ? this.noiseFloor * 0.9 + inRms * 0.1 : this.noiseFloor * 0.999 + inRms * 0.001;
      if (now - this.lastPitchAt >= PITCH_HOP_MS) {
        const hop = now - this.lastPitchAt;
        this.lastPitchAt = now;
        const gate = Math.max(0.006, this.noiseFloor * 3);
        const hz = inRms > gate ? detectPitch(frame, this.audio.sampleRate) : null;
        this.lastVoiced = hz != null;
        if (hz != null && (!playing || this.bargedIn)) this.pitch.push(now, hz);
        this.trackEcho(inRms, hz != null, now, Math.min(hop, 200), playing);
      }
    }
    if (this.duckedAt && now - this.duckedAt > DUCK_MAX_MS && this.turn?.kind !== "real") this.unduck();

    const inTarget = levelOf(inRms);
    this.inLevel += (inTarget - this.inLevel) * (inTarget > this.inLevel ? 0.5 : 0.12);
    if (this.inLevel < 0.004) this.inLevel = 0;
    if (this.outLevel < 0.004) this.outLevel = 0;
    void dt;

    if (now - this.lastEmit >= LEVEL_EMIT_MS) {
      const inputLevel = round2(this.inLevel);
      const outputLevel = round2(this.outLevel);
      if (Math.abs(inputLevel - this.state.inputLevel) >= 0.01 || Math.abs(outputLevel - this.state.outputLevel) >= 0.01) {
        this.lastEmit = now;
        this.set({ inputLevel, outputLevel });
      }
    }
  }

  /**
   * Learns how much of Mira's voice leaks into the mic (echoRatio, while the candidate is silent) and
   * measures how long VOICED mic energy has stayed well above that leak (hotMs). Typing is unvoiced.
   * A sustained hot mic while Mira talks ducks her immediately; Flux's StartOfTurn then confirms.
   */
  private trackEcho(inRms: number, voiced: boolean, now: number, dt: number, playing: boolean): void {
    const out = this.outRmsSmooth;
    if (!playing || out < 0.005) {
      this.hotMs = Math.max(0, this.hotMs - dt);
      return;
    }
    const quiet = now - this.lastSpeechActivity > 1500 && this.turn?.kind !== "real";
    if (quiet && !voiced) {
      this.echoRatio = this.echoRatio * 0.96 + Math.min(2, inRms / out) * 0.04;
      this.echoLearnMs += dt;
    }
    const threshold = Math.max(0.015, (this.echoLearnMs > 800 ? 2.5 * this.echoRatio : 1.2) * out + 2 * this.noiseFloor);
    const hot = voiced && inRms > threshold;
    this.hotMs = hot ? this.hotMs + dt : Math.max(0, this.hotMs - dt * 1.5);
    // hotMs is informational only: turn-taking is decided from STT words, never from mic energy
    // (a noisy room must not mute Mira).
  }

  private clearTimers(): void {
    this.cancelHold();
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
    this.clearTurnWatchdog();
  }

  private ttsMode(): "deepgram" | "browser" | "none" {
    if (this.opts().deepgram) return "deepgram";
    return typeof window !== "undefined" && "speechSynthesis" in window ? "browser" : "none";
  }

  private call(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      console.error("[voice] handler threw:", err);
    }
  }

  private set(patch: Partial<VoiceState>): void {
    let changed = false;
    for (const k of Object.keys(patch) as (keyof VoiceState)[]) {
      if (this.state[k] !== patch[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    if (!this.destroyed) this.emit(patch);
  }
}

function detectEngine(deepgram: boolean): VoiceEngine {
  if (typeof window === "undefined") return deepgram ? "deepgram" : "browser";
  if (deepgram && FluxStt.supported()) return "deepgram";
  if (BrowserStt.supported() && typeof navigator.mediaDevices?.getUserMedia === "function") return "browser";
  return "none";
}

function micErrorMessage(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access was denied. Allow it in your browser's site settings, or type your answers";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found. Connect one, or type your answers";
  if (name === "NotReadableError" || name === "AbortError") return "Your microphone is in use by another app";
  if (typeof navigator !== "undefined" && !navigator.mediaDevices) return "Microphone access needs a secure (https) connection";
  return "Couldn't access the microphone";
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
