"use client";
import type { AudioEngine } from "./audio";
import { SpeechOutput } from "./speech-output";
import { WsTts } from "./tts-ws";
import type { SpeechStream } from "./types";

type Mode = "deepgram" | "browser" | "none";

/**
 * Routes interviewer speech: Deepgram streaming TTS over /ws/tts when that socket is up (lowest latency),
 * otherwise the REST path (/api/voice/tts per sentence, streamed PCM), otherwise speechSynthesis.
 */
export class SpeechRouter {
  private ws: WsTts;
  private rest: SpeechOutput;
  private combined = false;

  constructor(
    audio: AudioEngine,
    private mode: () => Mode,
    private events: { onSpeaking(v: boolean): void; onPlaybackStart(): void },
  ) {
    const relay = {
      onSpeaking: () => this.emitSpeaking(),
      onPlaybackStart: () => events.onPlaybackStart(),
    };
    this.ws = new WsTts(audio, relay);
    this.rest = new SpeechOutput(audio, mode, relay);
  }

  /** open the streaming TTS socket early (it's warm by the time the first reply streams) */
  connect(): void {
    if (this.mode() === "deepgram" && typeof WebSocket !== "undefined") this.ws.connect();
  }

  unlock(): void {
    this.rest.unlock();
  }

  get streaming(): boolean {
    return this.ws.ready;
  }

  createStream(): SpeechStream {
    return this.mode() === "deepgram" && this.ws.ready ? this.ws.createStream() : this.rest.createStream();
  }

  speak(text: string): Promise<void> {
    const s = this.createStream();
    s.push(text);
    return s.end();
  }

  cancelAll(): void {
    this.ws.cancelAll();
    this.rest.cancelAll();
    this.emitSpeaking();
  }

  isPlaying(): boolean {
    return this.ws.isPlaying() || this.rest.isPlaying();
  }

  get speaking(): boolean {
    return this.ws.speaking || this.rest.speaking;
  }

  get lastEndedAt(): number {
    return Math.max(this.ws.lastEndedAt, this.rest.lastEndedAt);
  }

  recentText(ms: number): string {
    return `${this.ws.recentText(ms)} ${this.rest.recentText(ms)}`.trim();
  }

  close(): void {
    this.ws.close();
    this.rest.destroy();
  }

  private emitSpeaking(): void {
    const v = this.speaking;
    if (v === this.combined) return;
    this.combined = v;
    this.events.onSpeaking(v);
  }
}
