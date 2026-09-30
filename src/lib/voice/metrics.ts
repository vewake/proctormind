"use client";
import type { VoiceMetrics } from "@/lib/types";
import type { SttWord } from "./types";

/**
 * Paralinguistic features of one candidate utterance + a small heuristic model.
 *
 * Timing (from STT word timings; the browser engine synthesizes timings from result events):
 *   durationSec    = lastWord.end − firstWord.start                       (≥ 0.3 s)
 *   gap_i          = word_i.start − word_{i−1}.end
 *   pauses         = gaps ≥ 0.25 s  → pauseCount, meanPauseSec; longPauseCount = gaps > 1.2 s
 *   speechSec      = durationSec − Σ pauses
 *   wordsPerMinute = wordCount / max(durationSec, 1 s) × 60               (speaking rate incl. pauses)
 *   fillerCount    = uh/um/er/ah/hmm tokens (Deepgram filler_words=true) + discourse "like"
 *                    (utterance-initial, after a comma/filler/conjunction, or followed by a comma)
 *                    + "you know" / "I mean" / "basically"
 * Pitch (Web Audio, autocorrelation on voiced ~43 ms frames every ~50 ms, 70–400 Hz):
 *   pitchMeanHz / pitchStdHz over the utterance's voiced frames (null with < 5 frames)
 *   cv = std / mean; uptalk = mean pitch of the last 20 % of frames > 1.12 × median (on a non-question)
 *
 * Model (each score 0..1):
 *   rate    = 1 inside 120–170 wpm, linear to 0 at 60 and at 240
 *   filler  = 1 − clamp(fillers per 100 words / 12)
 *   pause   = ½(1 − clamp(long pauses per minute / 6)) + ½(1 − clamp((meanPause − 0.5) / 1.5))
 *   pitch   = 1 for cv in [0.10, 0.25]; → 0.3 at cv ≤ 0.04 (monotone); → 0.5 at cv ≥ 0.45; 0.6 if unknown
 *   asr     = clamp((mean word confidence − 0.6) / 0.35)   (mumbled speech transcribes with low confidence)
 *   confidence_raw = 0.28 rate + 0.24 filler + 0.20 pause + 0.14 pitch + 0.14 asr − 0.08 uptalk
 *   hesitation_raw = 0.35 (1−filler) + 0.30 (1−pause) + 0.20 slow + 0.10 monotone + 0.10 uptalk,
 *                    slow = clamp((110 − wpm) / 60), monotone = cv known and < 0.05
 *   Short utterances are shrunk toward 0.5 by reliability r = clamp(wordCount / 12):
 *   confidence = 0.5 + (confidence_raw − 0.5)·r, hesitation likewise.
 */

const FILLER_TOKENS = new Set(["uh", "um", "uhm", "umm", "uhh", "er", "erm", "ah", "hmm", "mm", "mhm"]);
const LIKE_AFTER = new Set(["um", "uh", "so", "and", "but", "was", "is", "it's", "i'm", "like", "just", "then", "or"]);
const LIKE_NOT_AFTER = new Set(["would", "i'd", "you'd", "we'd", "they'd", "looks", "look", "looked", "feel", "feels", "felt", "something", "seems", "more", "less", "things", "stuff", "anything", "nothing", "don't", "didn't", "not"]);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export function countFillers(words: { word: string; punctuated: string }[]): number {
  let n = 0;
  const w = words.map((x) => x.word.toLowerCase().replace(/[^a-z']/g, ""));
  for (let i = 0; i < w.length; i++) {
    const cur = w[i];
    const prev = i > 0 ? w[i - 1] : "";
    const next = i + 1 < w.length ? w[i + 1] : "";
    if (FILLER_TOKENS.has(cur)) n++;
    else if (cur === "like") {
      const prevComma = i > 0 && /,$/.test(words[i - 1].punctuated);
      const selfComma = /,$/.test(words[i].punctuated);
      if (!LIKE_NOT_AFTER.has(prev) && (i === 0 || prevComma || selfComma || LIKE_AFTER.has(prev))) n++;
    } else if (cur === "basically") n++;
    else if (cur === "know" && prev === "you" && !/^(that|what|how|the|why|when|where|if|about|a|it)$/.test(next)) n++;
    else if (cur === "mean" && prev === "i" && !/^(that|it|the|to)$/.test(next)) n++;
  }
  return n;
}

export interface MetricsInput {
  words: SttWord[];
  text: string;
  /** voiced pitch samples (Hz) over the utterance, in time order */
  pitch: number[];
}

export function computeVoiceMetrics({ words, text, pitch }: MetricsInput): VoiceMetrics {
  const ws = words.filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end));
  const wordCount = ws.length || text.split(/\s+/).filter(Boolean).length;
  const durationSec = ws.length ? Math.max(0.3, ws[ws.length - 1].end - ws[0].start) : Math.max(0.3, wordCount / 2.5);

  const pauses: number[] = [];
  for (let i = 1; i < ws.length; i++) {
    const gap = ws[i].start - ws[i - 1].end;
    if (gap >= 0.25) pauses.push(gap);
  }
  const pauseTotal = pauses.reduce((a, b) => a + b, 0);
  const meanPauseSec = pauses.length ? pauseTotal / pauses.length : 0;
  const longPauseCount = pauses.filter((p) => p > 1.2).length;
  const speechSec = Math.max(0, durationSec - pauseTotal);
  const wordsPerMinute = (wordCount / Math.max(durationSec, 1)) * 60;
  const fillerCount = ws.length
    ? countFillers(ws)
    : countFillers(text.split(/\s+/).filter(Boolean).map((w) => ({ word: w, punctuated: w })));

  // pitch statistics
  let pitchMeanHz: number | null = null;
  let pitchStdHz: number | null = null;
  let cv: number | null = null;
  let uptalk = false;
  if (pitch.length >= 5) {
    const mean = pitch.reduce((a, b) => a + b, 0) / pitch.length;
    const std = Math.sqrt(pitch.reduce((a, b) => a + (b - mean) ** 2, 0) / pitch.length);
    pitchMeanHz = mean;
    pitchStdHz = std;
    cv = std / mean;
    const sorted = [...pitch].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const tail = pitch.slice(Math.floor(pitch.length * 0.8));
    const tailMean = tail.reduce((a, b) => a + b, 0) / Math.max(1, tail.length);
    uptalk = tail.length >= 2 && tailMean > median * 1.12 && !/\?\s*$/.test(text);
  }

  // heuristic model
  const minutes = Math.max(durationSec / 60, 0.25);
  const rate = wordsPerMinute >= 120 && wordsPerMinute <= 170 ? 1 : wordsPerMinute < 120 ? clamp01((wordsPerMinute - 60) / 60) : clamp01((240 - wordsPerMinute) / 70);
  const filler = 1 - clamp01(((fillerCount / Math.max(1, wordCount)) * 100) / 12);
  const pause = 0.5 * (1 - clamp01(longPauseCount / minutes / 6)) + 0.5 * (1 - clamp01((meanPauseSec - 0.5) / 1.5));
  const pitchScore =
    cv == null ? 0.6 : cv >= 0.1 && cv <= 0.25 ? 1 : cv < 0.1 ? 0.3 + 0.7 * clamp01((cv - 0.04) / 0.06) : 1 - 0.5 * clamp01((cv - 0.25) / 0.2);
  const confs = ws.map((w) => w.confidence).filter((c) => Number.isFinite(c) && c > 0);
  const asr = confs.length ? clamp01((confs.reduce((a, b) => a + b, 0) / confs.length - 0.6) / 0.35) : 0.7;
  const slow = clamp01((110 - wordsPerMinute) / 60);
  const monotone = cv != null && cv < 0.05 ? 1 : 0;

  const confRaw = clamp01(0.28 * rate + 0.24 * filler + 0.2 * pause + 0.14 * pitchScore + 0.14 * asr - (uptalk ? 0.08 : 0));
  const hesRaw = clamp01(0.35 * (1 - filler) + 0.3 * (1 - pause) + 0.2 * slow + 0.1 * monotone + (uptalk ? 0.1 : 0));
  const r = clamp01(wordCount / 12);

  return {
    durationSec: round(durationSec),
    speechSec: round(speechSec),
    wordCount,
    wordsPerMinute: Math.round(wordsPerMinute),
    fillerCount,
    pauseCount: pauses.length,
    longPauseCount,
    meanPauseSec: round(meanPauseSec),
    pitchMeanHz: pitchMeanHz == null ? null : Math.round(pitchMeanHz),
    pitchStdHz: pitchStdHz == null ? null : round(pitchStdHz, 1),
    confidence: round(0.5 + (confRaw - 0.5) * r),
    hesitation: round(0.5 + (hesRaw - 0.5) * r),
  };
}

/**
 * Autocorrelation pitch detector (normalized, on a ~12 kHz decimated frame). Returns Hz for a voiced
 * frame (70–400 Hz, normalized correlation peak ≥ 0.8), else null.
 */
export function detectPitch(frame: Float32Array, sampleRate: number): number | null {
  const factor = Math.max(1, Math.round(sampleRate / 12_000));
  const sr = sampleRate / factor;
  const n = Math.floor(frame.length / factor);
  if (n < 128) return null;
  const x = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += frame[i * factor + k];
    x[i] = s / factor;
    mean += x[i];
  }
  mean /= n;
  for (let i = 0; i < n; i++) x[i] -= mean;

  const minLag = Math.floor(sr / 400);
  const maxLag = Math.min(Math.floor(sr / 70), n - 32);
  let bestLag = -1;
  let best = 0;
  const corr = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let num = 0;
    let e1 = 0;
    let e2 = 0;
    for (let i = 0; i + lag < n; i++) {
      num += x[i] * x[i + lag];
      e1 += x[i] * x[i];
      e2 += x[i + lag] * x[i + lag];
    }
    const r = e1 > 0 && e2 > 0 ? num / Math.sqrt(e1 * e2) : 0;
    corr[lag] = r;
  }
  // first strong peak (avoids octave errors from picking a later multiple)
  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    const r = corr[lag];
    if (r > 0.8 && r >= corr[lag - 1] && r >= corr[lag + 1]) {
      bestLag = lag;
      best = r;
      break;
    }
  }
  if (bestLag < 0 || best < 0.8) return null;
  const a = corr[bestLag - 1];
  const b = corr[bestLag];
  const c = corr[bestLag + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  const hz = sr / (bestLag + Math.max(-0.5, Math.min(0.5, shift)));
  return hz >= 70 && hz <= 400 ? hz : null;
}

/** Time-stamped voiced pitch samples (last ~90 s). */
export class PitchTrack {
  private samples: { t: number; hz: number }[] = [];
  push(t: number, hz: number): void {
    this.samples.push({ t, hz });
    if (this.samples.length > 2000) this.samples.splice(0, this.samples.length - 1800);
  }
  between(t0: number, t1: number): number[] {
    return this.samples.filter((s) => s.t >= t0 && s.t <= t1).map((s) => s.hz);
  }
  clear(): void {
    this.samples = [];
  }
}
