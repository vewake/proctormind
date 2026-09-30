"use client";
import type { AudioEngine } from "./audio";
import { SentenceSplitter, speakable } from "./text";
import type { SpeechStream } from "./types";

/**
 * Interviewer speech. Streams are queued FIFO and each stream's sentences are played strictly in order.
 *
 * Deepgram mode: every sentence is fetched from POST /api/voice/tts as raw 24 kHz PCM and played while it
 * downloads (chunks scheduled back-to-back on the AudioContext clock, ~150 ms jitter buffer), with the next
 * two sentences prefetched. A failed fetch falls back to speechSynthesis for that sentence.
 * Browser mode: speechSynthesis with the best English voice available.
 */

const PCM_RATE = 24_000;
const JITTER_SEC = 0.15;
const PREFETCH_AHEAD = 2;

type Mode = "deepgram" | "browser" | "none";

interface Clip {
  text: string;
  abort: AbortController;
  chunks: Float32Array[];
  bufferedSec: number;
  ended: boolean;
  failed: boolean;
  started: boolean;
  notify: (() => void) | null;
}

interface Segment {
  text: string;
  clip: Clip | null;
}

interface StreamState {
  id: number;
  splitter: SentenceSplitter;
  segments: Segment[];
  ended: boolean;
  cancelled: boolean;
  done: Promise<void>;
  resolve: () => void;
}

export interface SpeechEvents {
  onSpeaking(speaking: boolean): void;
  /** a new sentence started playing (resets barge-in state) */
  onPlaybackStart(): void;
}

export class SpeechOutput {
  private streams: StreamState[] = [];
  private nextId = 1;
  private pumping = false;
  private wake: (() => void) | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private playing: { text: string; startedAt: number } | null = null;
  private history: { text: string; startedAt: number; endedAt: number }[] = [];
  private synthActive = false;
  private generation = 0;
  lastEndedAt = 0;
  speaking = false;

  constructor(
    private audio: AudioEngine,
    private mode: () => Mode,
    private events: SpeechEvents,
  ) {}

  /** unlock speechSynthesis on iOS/Safari — call inside a user gesture */
  unlock(): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      const u = new SpeechSynthesisUtterance("");
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch {
      /* ignore */
    }
  }

  createStream(): SpeechStream {
    let resolve!: () => void;
    const done = new Promise<void>((r) => (resolve = r));
    const s: StreamState = { id: this.nextId++, splitter: new SentenceSplitter(20), segments: [], ended: false, cancelled: false, done, resolve };
    this.streams.push(s);
    return {
      push: (delta: string) => {
        if (s.ended || s.cancelled || !delta) return;
        for (const sentence of s.splitter.push(delta)) this.addSegment(s, sentence);
      },
      end: () => {
        if (!s.ended && !s.cancelled) {
          s.ended = true;
          const rest = s.splitter.flush();
          if (rest) this.addSegment(s, rest);
          this.kick();
        }
        return s.done;
      },
      cancel: () => this.cancelStream(s),
    };
  }

  speak(text: string): Promise<void> {
    const s = this.createStream();
    s.push(text);
    return s.end();
  }

  /** stop everything immediately */
  cancelAll(): void {
    for (const s of [...this.streams]) this.cancelStream(s);
    this.stopAudio();
  }

  isPlaying(): boolean {
    return this.playing != null || this.synthActive;
  }

  /** text the interviewer played in the last `ms` (for echo suppression) */
  recentText(ms: number): string {
    const since = performance.now() - ms;
    const parts = this.history.filter((h) => h.endedAt >= since).map((h) => h.text);
    if (this.playing) parts.push(this.playing.text);
    // the next queued sentence may already be leaking through when playback overlaps STT latency
    const next = this.streams[0]?.segments[0]?.text;
    if (next) parts.push(next);
    return parts.join(" ");
  }

  destroy(): void {
    this.cancelAll();
  }

  // ───────────────────────────── internals ─────────────────────────────

  private addSegment(s: StreamState, text: string): void {
    const clean = speakable(text);
    if (!clean) return;
    s.segments.push({ text: clean, clip: null });
    this.prefetch();
    this.kick();
  }

  private cancelStream(s: StreamState): void {
    if (s.cancelled) return;
    s.cancelled = true;
    s.ended = true;
    for (const seg of s.segments) seg.clip?.abort.abort();
    s.segments = [];
    const wasHead = this.streams[0] === s;
    this.streams = this.streams.filter((x) => x !== s);
    if (wasHead) this.stopAudio();
    s.resolve();
    this.kick();
  }

  private stopAudio(): void {
    this.generation++;
    for (const src of this.sources) {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    if (this.synthActive && typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    this.synthActive = false;
    if (this.playing) this.finishPlaying();
    this.wake?.();
  }

  private finishPlaying(): void {
    if (!this.playing) return;
    const now = performance.now();
    this.history.push({ text: this.playing.text, startedAt: this.playing.startedAt, endedAt: now });
    if (this.history.length > 12) this.history.shift();
    this.playing = null;
    this.lastEndedAt = now;
  }

  private setSpeaking(v: boolean): void {
    if (this.speaking === v) return;
    this.speaking = v;
    this.events.onSpeaking(v);
  }

  private kick(): void {
    if (this.wake) this.wake();
    if (!this.pumping) void this.pump();
  }

  private prefetch(): void {
    if (this.mode() !== "deepgram") return;
    let budget = PREFETCH_AHEAD + 1; // the head sentence + the next two
    for (const s of this.streams) {
      for (const seg of s.segments) {
        if (budget-- <= 0) return;
        if (!seg.clip) seg.clip = this.fetchClip(seg.text);
      }
    }
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    try {
      for (;;) {
        const s = this.streams[0];
        if (!s) break;
        const seg = s.segments[0];
        if (!seg) {
          if (s.ended) {
            this.streams.shift();
            s.resolve();
            continue;
          }
          // waiting for the LLM to finish the next sentence
          await new Promise<void>((r) => {
            this.wake = r;
            setTimeout(r, 250);
          });
          this.wake = null;
          continue;
        }
        const gen = this.generation;
        await this.playSegment(seg, gen);
        if (this.streams[0] === s && s.segments[0] === seg) s.segments.shift();
        this.prefetch();
      }
    } finally {
      this.pumping = false;
      this.setSpeaking(false);
    }
  }

  private async playSegment(seg: Segment, gen: number): Promise<void> {
    const mode = this.mode();
    if (mode === "none") return;
    if (mode === "deepgram") {
      seg.clip ??= this.fetchClip(seg.text);
      const ok = await this.playClip(seg.clip, gen);
      if (ok || gen !== this.generation) return;
    }
    if (gen !== this.generation) return;
    await this.playSynth(seg.text, gen);
  }

  private fetchClip(text: string): Clip {
    const clip: Clip = { text, abort: new AbortController(), chunks: [], bufferedSec: 0, ended: false, failed: false, started: false, notify: null };
    const ping = () => clip.notify?.();
    void (async () => {
      try {
        const res = await fetch("/api/voice/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, format: "pcm" }),
          signal: clip.abort.signal,
        });
        if (!res.ok || !res.body) throw new Error(`tts ${res.status}`);
        const reader = res.body.getReader();
        let carry: number | null = null;
        let pending: Float32Array[] = [];
        let pendingLen = 0;
        const flush = () => {
          if (!pendingLen) return;
          const merged = new Float32Array(pendingLen);
          let o = 0;
          for (const p of pending) {
            merged.set(p, o);
            o += p.length;
          }
          clip.chunks.push(merged);
          clip.bufferedSec += pendingLen / PCM_RATE;
          pending = [];
          pendingLen = 0;
          ping();
        };
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value?.length) continue;
          let bytes = value;
          if (carry != null) {
            const joined = new Uint8Array(bytes.length + 1);
            joined[0] = carry;
            joined.set(bytes, 1);
            bytes = joined;
            carry = null;
          }
          if (bytes.length % 2) {
            carry = bytes[bytes.length - 1];
            bytes = bytes.subarray(0, bytes.length - 1);
          }
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          const f = new Float32Array(bytes.length / 2);
          for (let i = 0; i < f.length; i++) f[i] = view.getInt16(i * 2, true) / 32768;
          pending.push(f);
          pendingLen += f.length;
          // schedule in ≥100 ms pieces (fewer source nodes), but release the first audio quickly
          if (pendingLen >= PCM_RATE * 0.1 || clip.chunks.length === 0) flush();
        }
        flush();
        clip.ended = true;
      } catch {
        clip.failed = true;
        clip.ended = true;
      }
      ping();
    })();
    return clip;
  }

  /** plays a streaming clip; false if it failed before producing audio */
  private async playClip(clip: Clip, gen: number): Promise<boolean> {
    const ctx = this.audio.ensure();
    const out = this.audio.output;
    if (!ctx || !out) return false;
    const waitForData = () =>
      new Promise<void>((r) => {
        clip.notify = r;
        setTimeout(r, 200);
      });

    // jitter buffer
    while (!clip.ended && clip.bufferedSec < JITTER_SEC && gen === this.generation) await waitForData();
    if (gen !== this.generation) return true;
    if (clip.chunks.length === 0) return !clip.failed ? true : false;

    let t = ctx.currentTime + 0.03;
    let index = 0;
    this.playing = { text: clip.text, startedAt: performance.now() };
    this.setSpeaking(true);
    this.events.onPlaybackStart();
    while (gen === this.generation) {
      while (index < clip.chunks.length && gen === this.generation) {
        const data = clip.chunks[index++];
        const buf = ctx.createBuffer(1, data.length, PCM_RATE);
        buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(out);
        if (t < ctx.currentTime) t = ctx.currentTime + 0.02; // underrun: resume with a tiny gap
        src.start(t);
        t += buf.duration;
        this.sources.add(src);
        src.onended = () => this.sources.delete(src);
      }
      if (clip.ended && index >= clip.chunks.length) break;
      await waitForData();
    }
    // wait for the scheduled audio to drain
    while (gen === this.generation && ctx.currentTime < t - 0.01) {
      await new Promise((r) => setTimeout(r, Math.min(250, Math.max(10, (t - ctx.currentTime) * 1000))));
    }
    if (gen === this.generation) this.finishPlaying();
    return true;
  }

  private playSynth(text: string, gen: number): Promise<void> {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const synth = window.speechSynthesis;
      const u = new SpeechSynthesisUtterance(text);
      const voice = pickVoice();
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? "en-US";
      u.rate = 1.03;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        this.synthActive = false;
        if (gen === this.generation) this.finishPlaying();
        resolve();
      };
      // Chrome occasionally never fires onend
      const guard = setTimeout(finish, 4000 + text.split(/\s+/).length * 450);
      u.onend = finish;
      u.onerror = finish;
      this.synthActive = true;
      this.playing = { text, startedAt: performance.now() };
      this.setSpeaking(true);
      this.events.onPlaybackStart();
      synth.speak(u);
    });
  }
}

let cachedVoice: SpeechSynthesisVoice | null | undefined;

/** best English voice: natural/neural/Google/Samantha first, then any en-US, then any English */
export function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  if (cachedVoice !== undefined && cachedVoice && voices.includes(cachedVoice)) return cachedVoice;
  const en = voices.filter((v) => /^en[-_]/i.test(v.lang) || v.lang === "en");
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|neural|premium|enhanced/i.test(v.name) ? 8 : 0) +
    (/google us english|google uk english female|samantha|aria|jenny|ava|zira/i.test(v.name) ? 6 : 0) +
    (/google/i.test(v.name) ? 2 : 0) +
    (/en[-_]US/i.test(v.lang) ? 2 : 0) +
    (v.localService ? 0 : 1);
  cachedVoice = [...en].sort((a, b) => score(b) - score(a))[0] ?? voices[0] ?? null;
  return cachedVoice;
}
