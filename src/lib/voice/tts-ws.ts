"use client";
import type { AudioEngine } from "./audio";
import { PcmPlayer } from "./pcm-player";
import { SpeechChunker, speakable } from "./text";
import type { SpeechStream } from "./types";

/**
 * Streaming interviewer speech over one session-long socket to our /ws/tts relay (Deepgram Aura WS).
 * LLM deltas → clause/sentence units → `Speak` + `Flush`; linear16 audio (at the AudioContext's rate when
 * possible) comes back in order and plays through one continuous worklet player (see pcm-player.ts). `cancelAll()` sends `Clear` and discards stale audio until
 * `Cleared` arrives. Each unit remembers its playback window, so the echo guard knows what Mira is saying.
 */


interface Unit {
  text: string;
  stream: StreamState;
  /** Deepgram replied Flushed: all audio for this unit has arrived */
  complete: boolean;
  startTime: number | null;
  endTime: number;
}

interface StreamState {
  chunker: SpeechChunker;
  units: Unit[];
  ended: boolean;
  cancelled: boolean;
  resolve: () => void;
  done: Promise<void>;
}

export interface WsTtsEvents {
  onSpeaking(speaking: boolean): void;
  onPlaybackStart(): void;
}

export class WsTts {
  private ws: WebSocket | null = null;
  private units: Unit[] = [];
  private _player: PcmPlayer | null = null;
  private discarding = false;
  private discardTimer: ReturnType<typeof setTimeout> | null = null;
  private history: { text: string; start: number; end: number }[] = [];
  private streams = new Set<StreamState>();
  private carry: number | null = null;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUs = false;
  private retries = 0;
  speaking = false;
  lastEndedAt = 0;

  constructor(
    private audio: AudioEngine,
    private events: WsTtsEvents,
    private interviewId: string | null = null,
  ) {}

  get ready(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.closedByUs = false;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const params = new URLSearchParams();
    if (this.interviewId) params.set("interviewId", this.interviewId);
    const player = this.player();
    if (player) params.set("rate", String(player.ttsRate));
    const ws = new WebSocket(`${proto}//${location.host}/ws/tts?${params.toString()}`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      if (typeof ev.data === "string") this.onControl(ev.data);
      else this.onAudio(ev.data as ArrayBuffer);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      // audio that was still expected will never arrive — finish what already played
      this.dropIncomplete();
      if (!this.closedByUs && this.retries < 5) setTimeout(() => this.connect(), 500 * 2 ** this.retries++);
    };
  }

  close(): void {
    this.closedByUs = true;
    this.cancelAll();
    try {
      this.ws?.close(1000, "done");
    } catch {
      /* ignore */
    }
    this.ws = null;
  }

  createStream(): SpeechStream {
    let resolve!: () => void;
    const done = new Promise<void>((r) => (resolve = r));
    const s: StreamState = { chunker: new SpeechChunker(), units: [], ended: false, cancelled: false, resolve, done };
    this.streams.add(s);
    return {
      push: (delta) => {
        if (s.ended || s.cancelled || !delta) return;
        for (const chunk of s.chunker.push(delta)) this.send(s, chunk);
      },
      say: (text) => {
        if (s.ended || s.cancelled || !text.trim()) return;
        this.send(s, text.trim());
      },
      end: () => {
        if (!s.ended && !s.cancelled) {
          s.ended = true;
          const rest = s.chunker.flush();
          if (rest) this.send(s, rest);
          this.checkStreams();
        }
        return s.done;
      },
      cancel: () => {
        if (s.cancelled) return;
        // units already sent share Deepgram's queue with everything else → clear it all
        if (s.units.length) this.cancelAll();
        s.cancelled = true;
        s.ended = true;
        this.finishStream(s);
      },
    };
  }

  speak(text: string): Promise<void> {
    const s = this.createStream();
    s.push(text);
    return s.end();
  }

  /** stop now: silence local audio, Clear Deepgram's queue, drop everything in flight */
  cancelAll(): void {
    const hadWork = this.units.length > 0 || this.isPlaying();
    this._player?.clear();
    if (this._player) this._player.expecting = false;
    this.recordPlayed(true);
    this.units = [];
    this.carry = null;
    if (hadWork && this.ready) {
      this.ws?.send(JSON.stringify({ type: "Clear" }));
      this.discarding = true;
      if (this.discardTimer) clearTimeout(this.discardTimer);
      this.discardTimer = setTimeout(() => (this.discarding = false), 3000);
    }
    for (const s of [...this.streams]) {
      s.cancelled = true;
      this.finishStream(s);
    }
    this.setSpeaking(false);
  }

  isPlaying(): boolean {
    return Boolean(this._player?.isPlaying());
  }

  /** what Mira said (or is saying) in the last `ms` — for echo matching */
  recentText(ms: number): string {
    const ctx = this.audio.ctx;
    if (!ctx) return "";
    const now = ctx.currentTime;
    const since = now - ms / 1000;
    const parts = this.history.filter((h) => h.end >= since).map((h) => h.text);
    for (const u of this.units) if (u.startTime != null && u.startTime <= now + 0.5) parts.push(u.text);
    return parts.join(" ");
  }

  // ───────────────────────────── internals ─────────────────────────────

  private send(s: StreamState, chunk: string): void {
    const text = speakable(chunk);
    if (!text) return;
    const unit: Unit = { text, stream: s, complete: false, startTime: null, endTime: 0 };
    s.units.push(unit);
    this.units.push(unit);
    if (!this.ready) {
      this.connect();
      // not connected: this unit can't be voiced — mark it done so the stream resolves
      unit.complete = true;
      this.checkStreams();
      return;
    }
    this.ws?.send(JSON.stringify({ type: "Speak", text }));
    this.ws?.send(JSON.stringify({ type: "Flush" }));
    const player = this.player();
    if (player) player.expecting = true;
  }

  private onControl(text: string): void {
    let msg: { type?: string };
    try {
      msg = JSON.parse(text) as { type?: string };
    } catch {
      return;
    }
    if (msg.type === "Cleared") {
      this.discarding = false;
      if (this.discardTimer) clearTimeout(this.discardTimer);
      this.carry = null;
    } else if (msg.type === "Flushed") {
      if (this.discarding) return;
      const u = this.units.find((x) => !x.complete);
      if (u) {
        u.complete = true;
        if (u.startTime == null) u.startTime = u.endTime = this.audio.ctx?.currentTime ?? 0;
      }
      if (this._player) this._player.expecting = this.units.some((x) => !x.complete);
      this._player?.flush();
      this.checkStreams();
    }
  }

  private onAudio(buf: ArrayBuffer): void {
    if (this.discarding) return;
    const unit = this.units.find((x) => !x.complete);
    const player = this.player();
    if (!unit || !player) return;
    let bytes = new Uint8Array(buf);
    if (this.carry != null) {
      const joined = new Uint8Array(bytes.length + 1);
      joined[0] = this.carry;
      joined.set(bytes, 1);
      bytes = joined;
      this.carry = null;
    }
    if (bytes.length % 2) {
      this.carry = bytes[bytes.length - 1];
      bytes = bytes.subarray(0, bytes.length - 1);
    }
    const n = bytes.length / 2;
    if (!n) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) samples[i] = view.getInt16(i * 2, true) / 32768;

    const { start, end } = player.push(samples);
    if (unit.startTime == null) unit.startTime = start;
    unit.endTime = end;
    this.scheduleDrainCheck(end);
    if (!this.speaking) {
      this.setSpeaking(true);
      this.events.onPlaybackStart();
    }
  }

  private player(): PcmPlayer | null {
    if (this._player) return this._player;
    const ctx = this.audio.ensure();
    const out = this.audio.output;
    if (!ctx || !out) return null;
    this._player = new PcmPlayer(ctx, out);
    this._player.onDrained(() => this.onDrained());
    return this._player;
  }

  /** belt and braces: re-check once the queued audio should have finished */
  private scheduleDrainCheck(end: number): void {
    const ctx = this.audio.ctx;
    if (!ctx) return;
    if (this.drainTimer) clearTimeout(this.drainTimer);
    this.drainTimer = setTimeout(() => this.onDrained(), Math.max(20, (end - ctx.currentTime) * 1000 + 60));
  }

  private onDrained(): void {
    this.recordPlayed(false);
    this.checkStreams();
    if (!this.isPlaying() && !this.units.some((u) => !u.complete)) {
      this.lastEndedAt = performance.now();
      this.setSpeaking(false);
    }
  }

  /** move finished units into the played history */
  private recordPlayed(all: boolean): void {
    const now = this.audio.ctx?.currentTime ?? 0;
    const keep: Unit[] = [];
    for (const u of this.units) {
      const played = u.complete && u.endTime <= now + 0.005;
      if ((all || played) && u.startTime != null) {
        this.history.push({ text: u.text, start: u.startTime, end: Math.min(u.endTime, now) });
        if (this.history.length > 12) this.history.shift();
      }
      if (!(all || played)) keep.push(u);
    }
    this.units = keep;
    if (all) this.lastEndedAt = performance.now();
  }

  /** resolve streams whose audio has fully played */
  private checkStreams(): void {
    const ctx = this.audio.ctx;
    const now = ctx?.currentTime ?? 0;
    let nextCheck = Infinity;
    for (const s of [...this.streams]) {
      if (!s.ended) continue;
      const pending = s.units.filter((u) => !u.complete);
      const lastEnd = Math.max(0, ...s.units.map((u) => u.endTime));
      if (pending.length === 0 && lastEnd <= now + 0.01) this.finishStream(s);
      else if (pending.length === 0) nextCheck = Math.min(nextCheck, lastEnd - now);
    }
    if (nextCheck !== Infinity) {
      if (this.drainTimer) clearTimeout(this.drainTimer);
      this.drainTimer = setTimeout(() => this.checkStreams(), Math.max(20, nextCheck * 1000 + 20));
    }
  }

  private finishStream(s: StreamState): void {
    if (!this.streams.has(s)) return;
    this.streams.delete(s);
    s.resolve();
  }

  private dropIncomplete(): void {
    for (const u of this.units) if (!u.complete) u.complete = true;
    this.discarding = false;
    this.checkStreams();
    if (!this.isPlaying()) this.setSpeaking(false);
  }

  private setSpeaking(v: boolean): void {
    if (this.speaking === v) return;
    this.speaking = v;
    this.events.onSpeaking(v);
  }
}
