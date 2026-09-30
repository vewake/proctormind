"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { VoiceSession, type VoiceState } from "./session";
import type { SpeechStream, TurnThresholds, UseVoiceOptions, VoiceController } from "./types";

const NOOP_STREAM: SpeechStream = { push() {}, end: () => Promise.resolve(), cancel() {} };

/**
 * Voice I/O for the interview room: Deepgram Flux STT (/ws/stt) + streaming Aura TTS (/ws/tts, REST fallback)
 * or the browser Web Speech API.
 * State updates are throttled (levels ≈ 20 fps); methods are stable across renders.
 */
export function useVoice(opts: UseVoiceOptions): VoiceController {
  const optsRef = useRef(opts);
  useLayoutEffect(() => {
    optsRef.current = opts;
  });

  const [state, setState] = useState<VoiceState>(() => ({
    engine: opts.deepgram ? "deepgram" : "browser",
    micState: "idle",
    error: null,
    interim: "",
    inputLevel: 0,
    outputLevel: 0,
    speaking: false,
    muted: false,
    userSpeaking: false,
  }));
  const sessionRef = useRef<VoiceSession | null>(null);

  useEffect(() => {
    const session = new VoiceSession(
      () => optsRef.current,
      (patch) => setState((prev) => ({ ...prev, ...patch })),
    );
    sessionRef.current = session;
    return () => {
      session.destroy();
      if (sessionRef.current === session) sessionRef.current = null;
    };
  }, []);

  const methods = useMemo(
    () => ({
      start: () => sessionRef.current?.start() ?? Promise.reject(new Error("Voice is not ready yet")),
      stop: () => sessionRef.current?.stop(),
      restart: () => sessionRef.current?.restart() ?? Promise.reject(new Error("Voice is not ready yet")),
      setMuted: (muted: boolean) => sessionRef.current?.setMuted(muted),
      speak: (text: string) => sessionRef.current?.speak(text) ?? Promise.resolve(),
      createSpeechStream: () => sessionRef.current?.createSpeechStream() ?? NOOP_STREAM,
      cancelSpeech: () => sessionRef.current?.cancelSpeech(),
      getInputVolume: () => sessionRef.current?.getInputVolume() ?? 0,
      getOutputVolume: () => sessionRef.current?.getOutputVolume() ?? 0,
      setKeyterms: (keyterms: string[]) => sessionRef.current?.setKeyterms(keyterms),
      setTurnThresholds: (t: TurnThresholds) => sessionRef.current?.setTurnThresholds(t),
    }),
    [],
  );

  return useMemo(() => ({ ...state, ...methods }), [state, methods]);
}
