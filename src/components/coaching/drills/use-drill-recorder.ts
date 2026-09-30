"use client";
import * as React from "react";
import { useVoice, type FinalUtterance } from "@/lib/voice";
import type { VoiceMetrics } from "@/lib/types";

/*
 * Records one spoken take with the app's live speech recognition (useVoice: the streaming engine when it's
 * available, the browser's own recognition otherwise). Each finished utterance is collected; on Stop the mic
 * is muted and we wait briefly for the utterance in flight to finish before releasing it, so the last
 * sentence isn't lost. Per-utterance voice metrics are merged into one VoiceMetrics for the whole take.
 */

export type RecorderPhase = "idle" | "starting" | "recording" | "finishing";

export interface Take {
  transcript: string;
  durationSec: number;
  voice: VoiceMetrics | null;
}

interface Segment {
  text: string;
  voice: VoiceMetrics;
  /** performance.now() when the utterance was delivered (≈ when it ended) */
  at: number;
}

/** how long Stop waits for the utterance in flight */
const FLUSH_MS = 2500;

function wavg(list: Segment[], value: (m: VoiceMetrics) => number | null, weight: (m: VoiceMetrics) => number): number | null {
  let num = 0;
  let den = 0;
  for (const s of list) {
    const v = value(s.voice);
    const w = weight(s.voice);
    if (v == null || !Number.isFinite(v) || w <= 0) continue;
    num += v * w;
    den += w;
  }
  return den > 0 ? num / den : null;
}

/** One VoiceMetrics for the whole take (gaps between utterances count as pauses). */
export function mergeMetrics(segs: Segment[]): VoiceMetrics | null {
  if (!segs.length) return null;
  const sum = (f: (m: VoiceMetrics) => number) => segs.reduce((a, s) => a + f(s.voice), 0);
  const words = sum((m) => m.wordCount);
  const talk = sum((m) => m.durationSec);
  const gaps: number[] = [];
  for (let i = 1; i < segs.length; i++) {
    const start = segs[i].at - segs[i].voice.durationSec * 1000;
    gaps.push(Math.max(0, (start - segs[i - 1].at) / 1000));
  }
  const gapTotal = gaps.reduce((a, b) => a + b, 0);
  const pauseCount = sum((m) => m.pauseCount) + gaps.length;
  const pauseTotal = sum((m) => m.meanPauseSec * m.pauseCount) + gapTotal;
  const durationSec = Math.max(0.3, talk + gapTotal);
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const pitchMean = wavg(segs, (m) => m.pitchMeanHz, (m) => m.speechSec);
  const pitchStd = wavg(segs, (m) => m.pitchStdHz, (m) => m.speechSec);
  return {
    durationSec: r2(durationSec),
    speechSec: r2(sum((m) => m.speechSec)),
    wordCount: words,
    wordsPerMinute: Math.round((words / Math.max(durationSec, 1)) * 60),
    fillerCount: sum((m) => m.fillerCount),
    pauseCount,
    longPauseCount: sum((m) => m.longPauseCount) + gaps.filter((g) => g > 1.2).length,
    meanPauseSec: r2(pauseCount ? pauseTotal / pauseCount : 0),
    pitchMeanHz: pitchMean == null ? null : Math.round(pitchMean),
    pitchStdHz: pitchStd == null ? null : Math.round(pitchStd * 10) / 10,
    confidence: r2(wavg(segs, (m) => m.confidence, (m) => m.wordCount) ?? 0.5),
    hesitation: r2(wavg(segs, (m) => m.hesitation, (m) => m.wordCount) ?? 0.5),
  };
}

export function useDrillRecorder(opts: {
  deepgram: boolean;
  /** hard cap in seconds */
  maxSec: number;
  /** called once when the cap is reached (the caller usually stops and submits) */
  onLimit?: () => void;
}) {
  const { deepgram, maxSec } = opts;
  const [phase, setPhase] = React.useState<RecorderPhase>("idle");
  const [segments, setSegments] = React.useState<Segment[]>([]);
  const [elapsed, setElapsed] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);

  const recording = React.useRef(false);
  const segsRef = React.useRef<Segment[]>([]);
  const startedAt = React.useRef(0);
  const timer = React.useRef<number | null>(null);
  const onLimit = React.useRef(opts.onLimit);
  const limitHit = React.useRef(false);

  const voice = useVoice({
    deepgram,
    onUtterance: (u: FinalUtterance) => {
      if (!recording.current || !u.text.trim()) return;
      const seg = { text: u.text.trim(), voice: u.voice, at: performance.now() };
      segsRef.current = [...segsRef.current, seg];
      setSegments(segsRef.current);
    },
  });
  const live = React.useRef({ interim: "", userSpeaking: false });
  const voiceRef = React.useRef(voice);
  React.useLayoutEffect(() => {
    voiceRef.current = voice;
    live.current = { interim: voice.interim, userSpeaking: voice.userSpeaking };
    onLimit.current = opts.onLimit;
  });

  const clearTimer = () => {
    if (timer.current != null) window.clearInterval(timer.current);
    timer.current = null;
  };

  React.useEffect(
    () => () => {
      recording.current = false;
      if (timer.current != null) window.clearInterval(timer.current);
      try {
        voiceRef.current.stop();
      } catch {}
    },
    [],
  );

  /** Must be called from a click (unlocks audio + asks for the mic). */
  const start = React.useCallback(async () => {
    setError(null);
    segsRef.current = [];
    setSegments([]);
    setElapsed(0);
    setPhase("starting");
    try {
      voiceRef.current.setMuted(false);
      await voiceRef.current.start();
    } catch (err) {
      setPhase("idle");
      setError(err instanceof Error ? err.message : "Couldn't start the microphone");
      return;
    }
    recording.current = true;
    limitHit.current = false;
    startedAt.current = performance.now();
    setPhase("recording");
    clearTimer();
    timer.current = window.setInterval(() => {
      const sec = (performance.now() - startedAt.current) / 1000;
      setElapsed(sec);
      if (sec >= maxSec && !limitHit.current) {
        limitHit.current = true;
        onLimit.current?.();
      }
    }, 200);
  }, [maxSec]);

  /** Stop and return the take (null when nothing was recorded). */
  const stop = React.useCallback(async (): Promise<Take | null> => {
    if (!recording.current) return null;
    clearTimer();
    const durationSec = (performance.now() - startedAt.current) / 1000;
    setElapsed(durationSec);
    setPhase("finishing");
    const v = voiceRef.current;
    v.setMuted(true);
    const t0 = performance.now();
    while (performance.now() - t0 < FLUSH_MS && (live.current.userSpeaking || live.current.interim.trim())) {
      await new Promise((r) => setTimeout(r, 120));
    }
    recording.current = false;
    const leftover = live.current.interim.trim();
    v.stop();
    v.setMuted(false);
    setPhase("idle");
    const segs = segsRef.current;
    const text = [...segs.map((s) => s.text), leftover].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    if (!text) return null;
    return { transcript: text, durationSec, voice: mergeMetrics(segs) };
  }, []);

  /** Discard the take. */
  const cancel = React.useCallback(() => {
    recording.current = false;
    clearTimer();
    voiceRef.current.stop();
    voiceRef.current.setMuted(false);
    segsRef.current = [];
    setSegments([]);
    setElapsed(0);
    setPhase("idle");
  }, []);

  const transcript = segments.map((s) => s.text).join(" ");
  return {
    phase,
    elapsed,
    error: error ?? (voice.micState === "error" ? voice.error : null),
    /** what has been heard so far + the sentence in progress */
    transcript,
    interim: phase === "recording" || phase === "finishing" ? voice.interim : "",
    level: voice.inputLevel,
    engine: voice.engine,
    unsupported: voice.engine === "none",
    start,
    stop,
    cancel,
  };
}
