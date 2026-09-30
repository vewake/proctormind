"use client";
import * as React from "react";
import { MicOff } from "@/components/icons";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { useSession, useVoiceView } from "./use-interview-session";
import { VoiceOrb, useSessionVolumes, type OrbVisualState } from "./voice-orb";
import { INTERVIEWER_NAME } from "./meta";

/**
 * The room has exactly five states, derived from the session + voice snapshots:
 * Mira is speaking · Listening · Mira is thinking · Mic off · Your turn.
 */
export type RoomStatusKind = "speaking" | "listening" | "thinking" | "mic-off" | "your-turn";

export interface RoomStatus {
  kind: RoomStatusKind;
  label: string;
  orb: OrbVisualState;
}

const STATUS: Record<RoomStatusKind, RoomStatus> = {
  speaking: { kind: "speaking", label: `${INTERVIEWER_NAME} is speaking`, orb: "talking" },
  listening: { kind: "listening", label: "Listening", orb: "listening" },
  thinking: { kind: "thinking", label: `${INTERVIEWER_NAME} is thinking`, orb: "thinking" },
  "mic-off": { kind: "mic-off", label: "Mic off", orb: "muted" },
  "your-turn": { kind: "your-turn", label: "Your turn", orb: "listening" },
};

const YOUR_TURN_TYPING: RoomStatus = { ...STATUS["your-turn"], orb: "idle" };

/** Candidate is mid-turn (Flux StartOfTurn → EndOfTurn), or live words are arriving. */
export function useUserSpeaking(ctl: SessionController): boolean {
  return useVoiceView(ctl, (v) => v.userSpeaking || v.interim !== "");
}

/** The microphone is on and streaming (not muted, blocked, unsupported or reconnecting). */
export function useMicLive(ctl: SessionController): boolean {
  return useVoiceView(ctl, (v) => v.engine !== "none" && v.micState === "listening" && !v.muted);
}

/** Voice input isn't available (blocked, failed, unsupported): the room switches to typing. */
export function useTypingMode(ctl: SessionController): boolean {
  const begun = useSession(ctl, (s) => s.begun);
  const unavailable = useVoiceView(ctl, (v) => v.engine === "none" || v.micState === "error");
  return begun && unavailable;
}

export function useRoomStatus(ctl: SessionController): RoomStatus {
  const begun = useSession(ctl, (s) => s.begun);
  const phase = useSession(ctl, (s) => s.phase);
  const advancing = useSession(ctl, (s) => s.advancing);
  const awaiting = useSession(ctl, (s) => s.awaitingCandidate);
  const speaking = useVoiceView(ctl, (v) => v.speaking);
  const userSpeaking = useUserSpeaking(ctl);
  const micLive = useMicLive(ctl);

  if (!begun) return STATUS["mic-off"];
  if (speaking || phase === "streaming" || phase === "trailing") return STATUS.speaking;
  if (micLive && userSpeaking) return STATUS.listening;
  if (phase === "waiting" || advancing) return STATUS.thinking;
  // typing (mic off/blocked): still say whose turn it is — the mic control already shows it's off
  if (!micLive) return awaiting ? YOUR_TURN_TYPING : STATUS["mic-off"];
  if (awaiting) return STATUS["your-turn"];
  return STATUS.listening;
}

const DOT: Record<RoomStatusKind, string> = {
  speaking: "bg-accent",
  listening: "bg-success",
  thinking: "bg-orange",
  "your-turn": "bg-accent",
  "mic-off": "",
};

function StatusMark({ kind }: { kind: RoomStatusKind }) {
  if (kind === "mic-off") return <MicOff weight="bold" className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />;
  const pulsing = kind === "speaking" || kind === "listening" || kind === "thinking";
  return (
    <span className="relative inline-flex size-1.5 shrink-0" aria-hidden>
      {pulsing && <span className={cn("absolute inset-0 animate-ping rounded-full opacity-60", DOT[kind])} />}
      <span className={cn("relative inline-flex size-1.5 rounded-full", DOT[kind])} />
    </span>
  );
}

/**
 * The status as a centred line (rail, under the orb — the live region) or as a small pill (above the question
 * in main; not live, so screen readers hear each change once).
 */
export function StatusIndicator({
  status,
  variant = "line",
  className,
}: {
  status: RoomStatus;
  variant?: "line" | "pill";
  className?: string;
}) {
  const strong = status.kind === "your-turn" || status.kind === "listening";
  if (variant === "pill") {
    return (
      <span
        className={cn(
          // fixed width: the label changes often, the row around it must not re-wrap or shift
          "inline-flex h-6 w-[8.75rem] shrink-0 items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-2 text-caption font-medium whitespace-nowrap",
          strong ? "text-fg" : "text-fg-muted",
          className,
        )}
      >
        <StatusMark kind={status.kind} />
        {status.label}
      </span>
    );
  }
  return (
    <p
      role="status"
      className={cn(
        "inline-flex items-center justify-center gap-2 text-center text-small font-medium tracking-[-0.005em] transition-colors duration-300",
        strong ? "text-fg" : "text-fg-muted",
        className,
      )}
    >
      <StatusMark kind={status.kind} />
      {status.label}
    </p>
  );
}

/** The orb bound to this session's live volumes (no React state on the audio path). */
export function LiveVoiceOrb({
  ctl,
  state,
  className,
  seed,
}: {
  ctl: SessionController;
  state: OrbVisualState;
  className?: string;
  seed?: number;
}) {
  const volumes = useSessionVolumes(ctl);
  const emphasis = useUserSpeaking(ctl);
  return <VoiceOrb state={state} volumes={volumes} emphasis={emphasis} className={className} seed={seed} />;
}
