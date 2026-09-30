"use client";

/**
 * Continuous PCM playback for the interviewer's streamed TTS.
 *
 * Why not one AudioBufferSourceNode per network chunk: every chunk boundary is a seam (a sample of gap or
 * overlap, plus a separate resample when rates differ) and every late chunk is an audible gap. On a loaded
 * laptop that sounds like crackling. Instead a single AudioWorklet node plays from a sample queue:
 * no seams, a small jitter buffer before starting (and again after any underrun), silence when starved.
 * Falls back to scheduled buffer sources where AudioWorklet is unavailable.
 */

/** audio queued before playback starts (and restarts after an underrun) — absorbs network/main-thread jitter */
const PREBUFFER_SEC = 0.3;
/** adaptive ceiling: each mid-utterance underrun grows the cushion by STEP up to this */
const PREBUFFER_MAX_SEC = 1.0;
const PREBUFFER_STEP_SEC = 0.15;

const PLAYER_WORKLET = /* js */ `
class PmPcmPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.cur = null;
    this.pos = 0;
    this.buffered = 0;
    this.playing = false;
    this.received = 0; // pushes seen so far: lets the main thread tell "empty" from "more audio in flight"
    this.prebuffer = Math.round(sampleRate * ${PREBUFFER_SEC});
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.type === "push") {
        this.queue.push(d.samples);
        this.buffered += d.samples.length;
        this.received++;
      } else if (d.type === "clear") {
        this.queue = [];
        this.cur = null;
        this.pos = 0;
        this.buffered = 0;
        this.playing = false;
      } else if (d.type === "prebuffer") {
        this.prebuffer = Math.round(sampleRate * d.sec);
      } else if (d.type === "flush") {
        // end of an utterance: play whatever is queued even if below the prebuffer threshold
        if (this.buffered > 0) this.playing = true;
        // nothing left (it ran dry just before the end was known): report it, or the owner waits forever
        else if (!this.playing) this.port.postMessage({ type: "drained", t: currentTime, n: this.received });
      }
    };
  }
  process(_inputs, outputs) {
    const out = outputs[0][0];
    if (!this.playing) {
      if (this.buffered >= this.prebuffer) this.playing = true;
      else { out.fill(0); return true; }
    }
    for (let i = 0; i < out.length; i++) {
      if (!this.cur || this.pos >= this.cur.length) {
        this.cur = this.queue.shift() || null;
        this.pos = 0;
        if (!this.cur) {
          out.fill(0, i);
          this.playing = false; // underrun: rebuffer before resuming
          this.port.postMessage({ type: "drained", t: currentTime, n: this.received });
          return true;
        }
      }
      out[i] = this.cur[this.pos++];
      this.buffered--;
    }
    return true;
  }
}
registerProcessor("pm-pcm-player", PmPcmPlayer);
`;

const loaded = new WeakSet<BaseAudioContext>();
async function loadWorklet(ctx: AudioContext): Promise<void> {
  if (loaded.has(ctx)) return;
  const url = URL.createObjectURL(new Blob([PLAYER_WORKLET], { type: "application/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
    loaded.add(ctx);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Linear resampler that keeps its phase across chunks (no seam at chunk boundaries). */
class Resampler {
  private pos = 0;
  private last = 0;
  constructor(
    private from: number,
    private to: number,
  ) {}
  process(input: Float32Array): Float32Array {
    if (this.from === this.to) return input;
    const step = this.from / this.to;
    const out: number[] = [];
    // position is in input samples, relative to input[0]; index -1 is the previous chunk's last sample
    while (this.pos < input.length - 1 || (this.pos < input.length && input.length === 1)) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = i < 0 ? this.last : input[i];
      const b = i + 1 < input.length ? input[i + 1] : input[i];
      out.push(a + (b - a) * frac);
      this.pos += step;
    }
    this.pos -= input.length;
    this.last = input[input.length - 1] ?? this.last;
    return Float32Array.from(out);
  }
  reset(): void {
    this.pos = 0;
    this.last = 0;
  }
}

export class PcmPlayer {
  /** sample rate to request from TTS (matches the context when possible → no resampling at all) */
  readonly ttsRate: number;
  private node: AudioWorkletNode | null = null;
  private ready: Promise<void> | null = null;
  private pending: Float32Array[] = [];
  private resampler: Resampler;
  /** estimated context time at which the queued audio finishes */
  private playhead = 0;
  // fallback path
  private sources = new Set<AudioBufferSourceNode>();
  private drainedCb: (() => void) | null = null;
  private prebufferSec = PREBUFFER_SEC;
  /** pushes posted to the worklet (compared with the count it has received when it reports running dry) */
  private posted = 0;
  /** set by the owner while more audio for the current utterance is still expected */
  expecting = false;
  /** playback health, exposed as window.__pmAudio for debugging */
  stats = { underruns: 0, prebufferSec: PREBUFFER_SEC, pushes: 0 };

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
  ) {
    // Aura generates 24 kHz; fetching it at 24 kHz halves the bandwidth (jittery connections stall less) and
    // the phase-continuous resampler below upsamples without seams.
    this.ttsRate = ctx.sampleRate === 16_000 ? 16_000 : 24_000;
    if (typeof window !== "undefined") (window as unknown as { __pmAudio?: unknown }).__pmAudio = this.stats;
    this.resampler = new Resampler(this.ttsRate, ctx.sampleRate);
    if (typeof AudioWorkletNode !== "undefined" && ctx.audioWorklet) {
      this.ready = loadWorklet(ctx)
        .then(() => {
          const node = new AudioWorkletNode(ctx, "pm-pcm-player", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
          node.port.onmessage = (e: MessageEvent<{ type?: string; n?: number }>) => {
            if (e.data?.type !== "drained") return;
            // audio posted after it ran dry is still on its way: it will play and report again
            if ((e.data.n ?? 0) < this.posted) return;
            if (this.expecting) return this.onUnderrun();
            // truly empty: the playhead estimate may have drifted (underruns, late start), so trust the worklet —
            // otherwise isPlaying() stays true and the interviewer never stops "speaking"
            this.playhead = Math.min(this.playhead, this.ctx.currentTime);
            this.drainedCb?.();
          };
          node.connect(this.out);
          this.node = node;
          for (const s of this.pending) {
            node.port.postMessage({ type: "push", samples: s }, [s.buffer]);
            this.posted++;
          }
          this.pending = [];
        })
        .catch((err: unknown) => {
          console.warn("[voice] PCM worklet unavailable, using buffer sources:", err);
          this.ready = null;
          const queued = this.pending;
          this.pending = [];
          for (const s of queued) this.scheduleBuffer(s);
        });
    }
  }

  /** ran dry mid-utterance (network or main-thread hiccup): grow the jitter buffer so it doesn't repeat */
  private onUnderrun(): void {
    this.stats.underruns++;
    if (this.prebufferSec < PREBUFFER_MAX_SEC) {
      this.prebufferSec = Math.min(PREBUFFER_MAX_SEC, this.prebufferSec + PREBUFFER_STEP_SEC);
      this.stats.prebufferSec = this.prebufferSec;
      this.node?.port.postMessage({ type: "prebuffer", sec: this.prebufferSec });
    }
    // the playhead estimate slipped by at least the rebuffer time
    this.playhead = Math.max(this.playhead, this.ctx.currentTime + this.prebufferSec);
    console.debug(`[voice] audio underrun #${this.stats.underruns} → jitter buffer ${Math.round(this.prebufferSec * 1000)} ms`);
  }

  /** called once all queued audio has played out */
  onDrained(cb: () => void): void {
    this.drainedCb = cb;
  }

  /**
   * Queue linear16-decoded samples (at `ttsRate`). Returns the estimated [start, end] context times of this
   * audio — used for echo matching and to know when an utterance finished.
   */
  push(samplesAtTtsRate: Float32Array): { start: number; end: number } {
    const samples = this.resampler.process(samplesAtTtsRate);
    const now = this.ctx.currentTime;
    const idle = this.playhead < now;
    if (idle) this.playhead = now + this.prebufferSec;
    this.stats.pushes++;
    const start = this.playhead;
    this.playhead += samples.length / this.ctx.sampleRate;
    if (!samples.length) return { start, end: this.playhead };
    if (this.node) {
      this.node.port.postMessage({ type: "push", samples }, [samples.buffer]);
      this.posted++;
    } else if (this.ready) this.pending.push(samples);
    else this.scheduleBuffer(samples, start);
    return { start, end: this.playhead };
  }

  /** an utterance's audio is complete: start playing even if the jitter buffer isn't full */
  flush(): void {
    this.node?.port.postMessage({ type: "flush" });
  }

  /** stop immediately and drop everything queued */
  clear(): void {
    this.pending = [];
    this.node?.port.postMessage({ type: "clear" });
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.resampler.reset();
    this.playhead = this.ctx.currentTime;
  }

  isPlaying(): boolean {
    return this.ctx.currentTime < this.playhead;
  }

  /** estimated end of queued audio (context time) */
  get end(): number {
    return this.playhead;
  }

  private scheduleBuffer(samples: Float32Array, at?: number): void {
    const buf = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    buf.getChannelData(0).set(samples);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.out);
    src.start(Math.max(this.ctx.currentTime, at ?? this.ctx.currentTime));
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size === 0 && this.ctx.currentTime >= this.playhead - 0.05) this.drainedCb?.();
    };
  }
}
