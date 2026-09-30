"use client";

/**
 * One AudioContext per voice session: mic analysis (levels + pitch frames, never routed to the speakers)
 * and interviewer playback (sources → gain → output analyser → destination).
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  private outGain: GainNode | null = null;
  private outAnalyser: AnalyserNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micBuf: Float32Array<ArrayBuffer> | null = null;
  private outBuf: Float32Array<ArrayBuffer> | null = null;

  static supported(): boolean {
    return typeof window !== "undefined" && Boolean(window.AudioContext ?? webkitCtor());
  }

  /** Create/resume the context. Call synchronously inside a user gesture the first time. */
  ensure(): AudioContext | null {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? webkitCtor();
      if (!Ctor) return null;
      try {
        // 48 kHz: divides evenly to Flux's 16 kHz for mic capture. "balanced" gives the output bigger buffers
        // than "interactive" — the tiny ones crackle on a busy laptop (WebGL orb + editor + speech).
        try {
          this.ctx = new Ctor({ latencyHint: "balanced", sampleRate: 48_000 });
        } catch {
          this.ctx = new Ctor({ latencyHint: "balanced" });
        }
      } catch {
        return null;
      }
      this.outGain = this.ctx.createGain();
      this.outAnalyser = this.ctx.createAnalyser();
      this.outAnalyser.fftSize = 1024;
      this.outGain.connect(this.outAnalyser);
      this.outAnalyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  get output(): AudioNode | null {
    return this.outGain;
  }

  /** soften (or restore) interviewer audio — used while a possible barge-in is being confirmed */
  duck(level: number): void {
    if (!this.ctx || !this.outGain) return;
    this.outGain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.outGain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.03);
  }

  attachMic(stream: MediaStream): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.detachMic();
    this.micSource = ctx.createMediaStreamSource(stream);
    this.micAnalyser = ctx.createAnalyser();
    this.micAnalyser.fftSize = 2048;
    this.micAnalyser.smoothingTimeConstant = 0;
    this.micSource.connect(this.micAnalyser);
    this.micBuf = new Float32Array(this.micAnalyser.fftSize);
  }

  detachMic(): void {
    try {
      this.micSource?.disconnect();
    } catch {
      /* ignore */
    }
    this.micSource = null;
    this.micAnalyser = null;
    this.micBuf = null;
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48_000;
  }

  /** latest mic frame (time domain) or null */
  micFrame(): Float32Array | null {
    if (!this.micAnalyser || !this.micBuf) return null;
    this.micAnalyser.getFloatTimeDomainData(this.micBuf);
    return this.micBuf;
  }

  outputRms(): number {
    if (!this.outAnalyser) return 0;
    this.outBuf ??= new Float32Array(this.outAnalyser.fftSize);
    this.outAnalyser.getFloatTimeDomainData(this.outBuf);
    return rms(this.outBuf);
  }

  close(): void {
    this.detachMic();
    const ctx = this.ctx;
    this.ctx = null;
    this.outGain = null;
    this.outAnalyser = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }
}

export function rms(buf: Float32Array): number {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}

/** RMS → 0..1 display level on a dB scale (−60 dB → 0, −12 dB → 1). */
export function levelOf(r: number): number {
  if (r <= 0) return 0;
  const db = 20 * Math.log10(r);
  return Math.min(1, Math.max(0, (db + 60) / 48));
}

function webkitCtor(): typeof AudioContext | undefined {
  return (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}
