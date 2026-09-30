"use client";
import type { AudioEngine } from "./audio";
import type { FluxEvent, FluxTurnEvent, SttCallbacks, SttEngine, SttWord, TurnThresholds } from "./types";

/**
 * Deepgram Flux STT through our relay (/ws/stt). Mic audio is captured by an AudioWorklet, box-filter
 * decimated to 16 kHz mono linear16 and sent in 80 ms frames. Audio flows continuously — while muted the
 * worklet sends silence (Flux rejects KeepAlive and closes idle streams). Keyterms and end-of-turn thresholds go
 * out as a Flux `Configure` after every (re)connect and whenever they change.
 */

const FRAME_SAMPLES = 1280; // 80 ms @ 16 kHz
const BACKOFF_MS = [300, 800, 1600, 3200, 6400];
const OPEN_TIMEOUT_MS = 8_000;
const MAX_PENDING_FRAMES = 40; // ~3 s while (re)connecting

const CAPTURE_WORKLET = `
class PmPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.acc = 0; this.sum = 0; this.n = 0;
    this.buf = new Int16Array(${FRAME_SAMPLES}); this.len = 0; this.muted = false;
    this.port.onmessage = (e) => { if (e.data && e.data.type === "mute") this.muted = !!e.data.value; };
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i]; this.n++; this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        let v = this.muted ? 0 : this.sum / this.n;
        this.sum = 0; this.n = 0;
        v = v > 1 ? 1 : v < -1 ? -1 : v;
        this.buf[this.len++] = v < 0 ? v * 0x8000 : v * 0x7fff;
        if (this.len === ${FRAME_SAMPLES}) {
          this.port.postMessage(this.buf.buffer, [this.buf.buffer]);
          this.buf = new Int16Array(${FRAME_SAMPLES}); this.len = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("pm-pcm-capture", PmPcmCapture);
`;

const loadedContexts = new WeakSet<BaseAudioContext>();

async function ensureWorklet(ctx: AudioContext): Promise<void> {
  if (loadedContexts.has(ctx)) return;
  const url = URL.createObjectURL(new Blob([CAPTURE_WORKLET], { type: "application/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
    loadedContexts.add(ctx);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface FluxWord {
  word?: string;
  confidence?: number;
  start?: number;
  end?: number;
}
interface FluxMessage {
  type?: string;
  event?: string;
  turn_index?: number;
  transcript?: string;
  words?: FluxWord[];
  end_of_turn_confidence?: number;
  description?: string;
}

interface Conn {
  ws: WebSocket;
  opened: boolean;
  retiring: boolean;
  pending: ArrayBuffer[];
  /** performance.now() of this stream's audio time 0 */
  clockOrigin: number | null;
}

export class FluxStt implements SttEngine {
  readonly kind = "deepgram" as const;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private conn: Conn | null = null;
  private keyterms: string[] = [];
  private thresholds: TurnThresholds | null = null;
  private stopped = true;
  private everOpened = false;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private firstOpen: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private interviewId: string | null;

  constructor(
    private audio: AudioEngine,
    private cb: SttCallbacks,
    opts: { interviewId?: string | null } = {},
  ) {
    this.interviewId = opts.interviewId ?? null;
  }

  static supported(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof WebSocket !== "undefined" &&
      typeof AudioWorkletNode !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia)
    );
  }

  async start(stream: MediaStream): Promise<void> {
    this.stopped = false;
    const ctx = this.audio.ensure();
    if (!ctx) throw new Error("Web Audio is unavailable");
    await ensureWorklet(ctx);
    if (this.stopped) return;
    this.source = ctx.createMediaStreamSource(stream);
    this.node = new AudioWorkletNode(ctx, "pm-pcm-capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    this.sink = ctx.createGain();
    this.sink.gain.value = 0; // keeps the worklet pulled by the graph without making any sound
    this.source.connect(this.node);
    this.node.connect(this.sink);
    this.sink.connect(ctx.destination);
    this.node.port.onmessage = (e: MessageEvent<ArrayBuffer>) => this.onFrame(e.data);

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out connecting to the speech service")), OPEN_TIMEOUT_MS);
      this.firstOpen = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
      this.open();
    });
  }

  setMuted(muted: boolean): void {
    // silence keeps flowing so Flux keeps the stream (and closes any open turn naturally)
    this.node?.port.postMessage({ type: "mute", value: muted });
  }

  setKeyterms(keyterms: string[]): void {
    this.keyterms = keyterms.slice(0, 100);
    this.sendConfigure();
  }

  setTurnThresholds(t: TurnThresholds): void {
    const prev = this.thresholds;
    if (prev && prev.eotThreshold === t.eotThreshold && prev.eotTimeoutMs === t.eotTimeoutMs) return;
    this.thresholds = { ...t };
    this.sendConfigure();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    try {
      this.source?.disconnect();
      this.node?.disconnect();
      this.sink?.disconnect();
    } catch {
      /* ignore */
    }
    if (this.node) this.node.port.onmessage = null;
    this.source = null;
    this.node = null;
    this.sink = null;
    const c = this.conn;
    this.conn = null;
    if (c) this.retire(c);
    this.firstOpen?.reject(new Error("stopped"));
    this.firstOpen = null;
  }

  // ───────────────────────────── socket ─────────────────────────────

  private url(): string {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const q = this.interviewId ? `?interviewId=${encodeURIComponent(this.interviewId)}` : "";
    return `${proto}//${location.host}/ws/stt${q}`;
  }

  private open(): void {
    const ws = new WebSocket(this.url());
    ws.binaryType = "arraybuffer";
    const c: Conn = { ws, opened: false, retiring: false, pending: [], clockOrigin: null };
    this.conn = c;
    ws.onopen = () => {
      c.opened = true;
      this.everOpened = true;
      this.attempts = 0;
      this.sendConfigure();
      for (const f of c.pending) ws.send(f);
      c.pending = [];
      this.cb.onConnection("listening");
      this.firstOpen?.resolve();
      this.firstOpen = null;
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string" || this.conn !== c) return;
      let msg: FluxMessage;
      try {
        msg = JSON.parse(ev.data) as FluxMessage;
      } catch {
        return;
      }
      this.handleMessage(msg, c);
    };
    ws.onclose = () => {
      if (c.retiring || this.stopped || this.conn !== c) return;
      this.conn = null;
      this.scheduleReconnect(c.opened);
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private onFrame(frame: ArrayBuffer): void {
    const c = this.conn;
    if (!c) return;
    // stream time 0 = capture time of the first frame this connection carries
    c.clockOrigin ??= performance.now() - 80;
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(frame);
    else if (c.ws.readyState === WebSocket.CONNECTING) {
      c.pending.push(frame);
      if (c.pending.length > MAX_PENDING_FRAMES) {
        c.pending.shift();
        c.clockOrigin += 80;
      }
    }
  }

  /** one Configure carries everything we tune (keyterms are always re-sent so a thresholds-only update can't drop them) */
  private sendConfigure(): void {
    const c = this.conn;
    if (!c || c.ws.readyState !== WebSocket.OPEN) return;
    const msg: { type: "Configure"; keyterms?: string[]; thresholds?: { eot_threshold: number; eot_timeout_ms: number } } = {
      type: "Configure",
    };
    if (this.keyterms.length) msg.keyterms = this.keyterms;
    if (this.thresholds) {
      msg.thresholds = { eot_threshold: this.thresholds.eotThreshold, eot_timeout_ms: Math.round(this.thresholds.eotTimeoutMs) };
    }
    if (!msg.keyterms && !msg.thresholds) return;
    c.ws.send(JSON.stringify(msg));
  }

  private retire(c: Conn): void {
    c.retiring = true;
    try {
      if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify({ type: "CloseStream" }));
      c.ws.close(1000, "done");
    } catch {
      /* ignore */
    }
  }

  private scheduleReconnect(wasOpen: boolean): void {
    if (!this.everOpened && this.attempts >= 1) {
      const msg = "Couldn't connect to the speech service";
      this.firstOpen?.reject(new Error(msg));
      this.firstOpen = null;
      this.cb.onFatal(msg, true);
      return;
    }
    if (this.attempts >= BACKOFF_MS.length) {
      this.cb.onFatal("Lost connection to the speech service", true);
      return;
    }
    const delay = BACKOFF_MS[this.attempts++];
    if (wasOpen) this.cb.onConnection("connecting");
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.open();
    }, delay);
  }

  private handleMessage(msg: FluxMessage, c: Conn): void {
    if (msg.type === "TurnInfo" && msg.event) {
      const words: SttWord[] = (msg.words ?? []).map((w) => ({
        word: (w.word ?? "").toLowerCase(),
        punctuated: w.word ?? "",
        start: w.start ?? 0,
        end: w.end ?? 0,
        confidence: w.confidence ?? 0,
      }));
      const ev: FluxTurnEvent = {
        event: msg.event as FluxEvent,
        turnIndex: msg.turn_index ?? 0,
        transcript: (msg.transcript ?? "").trim(),
        words,
        clockOrigin: c.clockOrigin ?? performance.now(),
        endOfTurnConfidence: msg.end_of_turn_confidence ?? 0,
      };
      this.cb.onTurn?.(ev);
    } else if (msg.type === "Error") {
      console.warn("[voice] Flux error:", msg.description ?? msg);
    } else if (msg.type === "ConfigureFailure") {
      console.warn("[voice] Flux configure failed:", msg);
    }
  }
}
