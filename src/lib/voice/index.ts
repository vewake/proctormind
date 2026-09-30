"use client";
/**
 * Client voice library (see docs/ARCHITECTURE.md): `useVoice()` + types. Consumed by the interview room.
 *   use-voice.ts     React hook (stable methods, throttled state)
 *   session.ts       engine selection, Flux turn-taking, echo guard, barge-in, levels, pitch
 *   stt-flux.ts      AudioWorklet 16 kHz PCM → /ws/stt relay → Deepgram Flux (turn events, keyterms)
 *   stt-browser.ts   SpeechRecognition fallback
 *   tts-ws.ts        streaming Aura TTS over /ws/tts (Speak/Flush/Clear, gapless PCM)
 *   speech-output.ts REST fallback: /api/voice/tts per sentence (streamed PCM) / speechSynthesis
 *   speech.ts        routes speech between the two
 *   metrics.ts       VoiceMetrics (wpm, fillers, pauses, pitch) + confidence/hesitation model
 */
export { useVoice } from "./use-voice";
export { computeVoiceMetrics, countFillers, detectPitch } from "./metrics";
export {
  isAckOnly,
  isBackchannelOnly,
  isHesitationOnly,
  looksIncomplete,
  normalizeComplexityText,
  SentenceSplitter,
  SpeechChunker,
  speakable,
} from "./text";
export type {
  FinalUtterance,
  MicState,
  SpeechStream,
  TurnThresholds,
  UseVoiceOptions,
  VoiceController,
  VoiceEngine,
} from "./types";
