"use client";
import * as React from "react";

/** Split text into sentence-aligned chunks the speech endpoint accepts. */
function chunks(text: string, max = 700): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Read text aloud in Mira's voice (the app's speech endpoint), falling back to the browser's voice when it's
 * unavailable or today's voice budget is used up. One utterance at a time.
 */
export function useSpeak() {
  const [speaking, setSpeaking] = React.useState(false);
  const cancel = React.useRef<(() => void) | null>(null);

  const stop = React.useCallback(() => {
    cancel.current?.();
    cancel.current = null;
    setSpeaking(false);
  }, []);

  React.useEffect(() => stop, [stop]);

  const browserSpeak = React.useCallback((parts: string[], isCancelled: () => boolean) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      u.rate = 1.02;
      if (i === parts.length - 1) u.onend = () => !isCancelled() && setSpeaking(false);
      window.speechSynthesis.speak(u);
    });
  }, []);

  const speak = React.useCallback(
    async (text: string) => {
      stop();
      const parts = chunks(text);
      if (!parts.length) return;
      let cancelled = false;
      let audio: HTMLAudioElement | null = null;
      const controller = new AbortController();
      cancel.current = () => {
        cancelled = true;
        controller.abort();
        audio?.pause();
        if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
      };
      setSpeaking(true);
      for (let i = 0; i < parts.length; i++) {
        if (cancelled) return;
        let res: Response;
        try {
          res = await fetch("/api/voice/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: parts[i], format: "mp3" }),
            signal: controller.signal,
          });
        } catch {
          if (!cancelled) browserSpeak(parts.slice(i), () => cancelled);
          return;
        }
        if (!res.ok) {
          if (!cancelled) browserSpeak(parts.slice(i), () => cancelled);
          return;
        }
        const url = URL.createObjectURL(await res.blob());
        audio = new Audio(url);
        try {
          await new Promise<void>((resolve, reject) => {
            audio!.onended = () => resolve();
            audio!.onerror = () => reject(new Error("playback failed"));
            audio!.play().catch(reject);
          });
        } catch {
          URL.revokeObjectURL(url);
          if (!cancelled) browserSpeak(parts.slice(i), () => cancelled);
          return;
        }
        URL.revokeObjectURL(url);
      }
      if (!cancelled) setSpeaking(false);
    },
    [browserSpeak, stop],
  );

  return { speak, stop, speaking };
}
