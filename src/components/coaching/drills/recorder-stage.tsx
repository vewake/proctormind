"use client";
import * as React from "react";
import { Keyboard, Mic, Stop, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { DRILL_MAX_CHARS, formatSec, wordsOf } from "@/lib/coaching";
import { cn } from "@/lib/utils";
import { TimerRing } from "./timer-ring";
import type { Take, useDrillRecorder } from "./use-drill-recorder";

type Recorder = ReturnType<typeof useDrillRecorder>;

/**
 * The recording area shared by both drills: timer ring, the main button, the words heard so far, and a
 * "type it instead" fallback when the microphone isn't available.
 */
export function RecorderStage({
  rec,
  targetSec,
  maxSec,
  caption,
  busy,
  startLabel = "Start recording",
  onStart,
  onStop,
  onTyped,
}: {
  rec: Recorder;
  targetSec: number;
  maxSec: number;
  caption?: string;
  /** feedback is being prepared */
  busy: boolean;
  startLabel?: string;
  onStart: () => void;
  onStop: () => void;
  onTyped: (take: Take) => void;
}) {
  const [typing, setTyping] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  const recording = rec.phase === "recording";
  const finishing = rec.phase === "finishing" || busy;
  const starting = rec.phase === "starting";
  const heard = [rec.transcript, rec.interim].filter(Boolean).join(" ");
  const micProblem = Boolean(rec.error) || rec.unsupported;

  const submitTyped = () => {
    const text = typed.trim();
    if (wordsOf(text).length < 3) return;
    // typed takes carry no voice numbers; estimate speaking time at ~150 words a minute
    onTyped({ transcript: text.slice(0, DRILL_MAX_CHARS), durationSec: Math.max(5, (wordsOf(text).length / 150) * 60), voice: null });
    setTyped("");
    setTyping(false);
  };

  if (typing) {
    return (
      <div className="flex flex-col gap-3">
        <label htmlFor="drill-typed" className="text-small font-medium text-fg">
          Type your answer the way you&apos;d say it
        </label>
        <Textarea
          id="drill-typed"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          maxLength={DRILL_MAX_CHARS}
          className="min-h-40"
          placeholder="I'm a…"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submitTyped();
          }}
        />
        <p className="text-caption text-fg-subtle">
          Without a recording we can only coach the words, not your pace or pauses.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button className="bg-accent-solid hover:bg-accent-solid-hover" onClick={submitTyped} loading={busy} disabled={wordsOf(typed).length < 3}>
            Get feedback
          </Button>
          <Button variant="ghost" onClick={() => setTyping(false)}>
            Back to recording
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <TimerRing elapsed={rec.elapsed} target={targetSec} level={rec.level} active={recording} caption={caption} />

      <div className="flex flex-wrap items-center justify-center gap-2">
        {recording || finishing ? (
          <>
            <Button
              size="lg"
              className="bg-accent-solid hover:bg-accent-solid-hover"
              onClick={onStop}
              loading={finishing}
              disabled={!recording}
            >
              {!finishing && <Stop weight="fill" aria-hidden />}
              {finishing ? "Listening back…" : "Stop and get feedback"}
            </Button>
            {recording && (
              <Button size="lg" variant="ghost" onClick={rec.cancel}>
                <X aria-hidden />
                Discard
              </Button>
            )}
          </>
        ) : (
          <Button size="lg" className="bg-accent-solid hover:bg-accent-solid-hover" onClick={onStart} loading={starting} disabled={rec.unsupported}>
            {!starting && <Mic weight="fill" aria-hidden />}
            {starting ? "Starting the microphone…" : startLabel}
          </Button>
        )}
      </div>

      <p className="text-caption text-fg-subtle" aria-live="polite">
        {recording
          ? `Recording — stops on its own at ${formatSec(maxSec)}.`
          : finishing
            ? "Scoring your take — this takes a few seconds."
            : rec.unsupported
              ? "Voice input isn't supported in this browser."
              : "Speak as you would to an interviewer. Nothing is recorded until you press start."}
      </p>

      {(recording || finishing || heard) && (
        <div
          className={cn(
            "w-full rounded-xl border border-line bg-surface-2 px-4 py-3 text-left",
            !heard && "text-fg-subtle",
          )}
        >
          <p className="text-caption font-medium text-fg-subtle">What we&apos;re hearing</p>
          <p className="mt-1 max-h-40 overflow-y-auto text-body text-fg">
            {rec.transcript}
            {rec.interim && <span className="text-fg-muted"> {rec.interim}</span>}
            {!heard && <span className="text-fg-subtle">Start talking…</span>}
          </p>
        </div>
      )}

      {micProblem && !recording && (
        <div className="flex w-full flex-col items-center gap-2 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3">
          {rec.error && <p className="text-small text-warning-fg">{rec.error}</p>}
          <Button variant="secondary" size="sm" onClick={() => setTyping(true)}>
            <Keyboard aria-hidden />
            Type it instead
          </Button>
        </div>
      )}
    </div>
  );
}
