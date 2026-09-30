"use client";
import type { SttCallbacks, SttEngine, SttWord } from "./types";

/** Minimal Web Speech API typings (not in every TS DOM lib). */
interface RecAlternative {
  transcript: string;
  confidence: number;
}
interface RecResult {
  isFinal: boolean;
  length: number;
  [index: number]: RecAlternative;
}
interface RecEvent {
  resultIndex: number;
  results: { length: number; [index: number]: RecResult };
}
interface RecErrorEvent {
  error: string;
}
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((e: RecEvent) => void) | null;
  onerror: ((e: RecErrorEvent) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Browser SpeechRecognition (continuous + interim), auto-restarted while running. Word timings are
 * synthesized from result-event times: a word "ends" when it first shows up in a result; when a gap
 * between events exceeds 0.8 s the new words are packed just before the event, leaving a measurable pause.
 */
export class BrowserStt implements SttEngine {
  readonly kind = "browser" as const;
  private rec: Recognition | null = null;
  private running = false;
  private muted = false;
  private restarts = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private phraseEvents: { t: number; words: number }[] = [];

  constructor(private cb: SttCallbacks) {}

  static supported(): boolean {
    return ctor() != null;
  }

  async start(): Promise<void> {
    const C = ctor();
    if (!C) throw new Error("Speech recognition isn't available in this browser");
    this.running = true;
    this.launch(C);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.running) return;
    if (muted) this.rec?.abort();
    else {
      const C = ctor();
      if (C) this.launch(C);
    }
  }

  stop(): void {
    this.running = false;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    const r = this.rec;
    this.rec = null;
    if (r) {
      r.onend = null;
      r.onresult = null;
      r.onerror = null;
      try {
        r.abort();
      } catch {
        /* ignore */
      }
    }
  }

  private launch(C: RecognitionCtor): void {
    if (this.rec) {
      this.rec.onend = null;
      try {
        this.rec.abort();
      } catch {
        /* ignore */
      }
    }
    const r = new C();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language?.startsWith("en") ? navigator.language : "en-US";
    r.maxAlternatives = 1;
    r.onspeechstart = () => this.cb.onSpeechStarted();
    r.onresult = (e) => this.onResult(e);
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.running = false;
        this.cb.onFatal("Microphone access was denied for speech recognition", false);
      } else if (e.error === "audio-capture") {
        this.running = false;
        this.cb.onFatal("No microphone was found", false);
      }
      // no-speech / aborted / network: onend restarts
    };
    r.onend = () => {
      if (!this.running || this.muted || this.rec !== r) return;
      if (++this.restarts > 50) {
        this.cb.onFatal("Speech recognition keeps stopping — try reloading, or type instead", false);
        return;
      }
      this.restartTimer = setTimeout(() => {
        if (this.running && !this.muted && this.rec === r) {
          try {
            r.start();
          } catch {
            this.launch(C);
          }
        }
      }, 250);
    };
    this.rec = r;
    try {
      r.start();
      this.cb.onConnection("listening");
    } catch {
      /* already started */
    }
  }

  private onResult(e: RecEvent): void {
    const now = performance.now() / 1000;
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      const text = (res[0]?.transcript ?? "").trim();
      if (!text) continue;
      if (res.isFinal) {
        const words = this.synthesizeWords(text, now, res[0]?.confidence ?? 0.8);
        this.phraseEvents = [];
        this.restarts = 0;
        this.cb.onResult({ text, words, isFinal: true, speechFinal: true });
      } else interim += (interim ? " " : "") + text;
    }
    if (interim) {
      this.phraseEvents.push({ t: now, words: interim.split(/\s+/).length });
      this.cb.onResult({ text: interim, words: [], isFinal: false, speechFinal: false });
    }
  }

  private synthesizeWords(text: string, now: number, confidence: number): SttWord[] {
    const tokens = text.split(/\s+/).filter(Boolean);
    const events = [...this.phraseEvents, { t: now, words: tokens.length }];
    const words: SttWord[] = [];
    let prevT = events[0].t - 0.4;
    let prevCount = 0;
    for (const ev of events) {
      const count = Math.min(tokens.length, Math.max(prevCount, ev.words));
      const n = count - prevCount;
      if (n > 0) {
        const span = ev.t - prevT;
        // long gap between events → words were spoken just before this event (pause before them)
        const start = span > 0.8 ? ev.t - Math.min(span, 0.32 * n) : prevT;
        const step = (ev.t - start) / n;
        for (let k = 0; k < n; k++) {
          const tok = tokens[prevCount + k];
          const s = start + k * step;
          words.push({ word: tok.toLowerCase().replace(/[^a-z0-9']/g, ""), punctuated: tok, start: s, end: s + step * 0.85, confidence });
        }
      }
      prevCount = count;
      prevT = ev.t;
    }
    return words;
  }
}
