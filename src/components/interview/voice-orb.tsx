"use client";
import * as React from "react";
import { Orb, type OrbMode } from "@/components/ui/orb";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";

/** Visual states the room uses (paused = before Begin / between states, drawn like muted). */
export type OrbVisualState = "idle" | "listening" | "talking" | "thinking" | "muted" | "paused";

interface VolumeGetters {
  getInput: () => number;
  getOutput: () => number;
}

/** Non-reactive 0..1 volume getters for a session (read by the orb every frame, never through React state). */
export function useSessionVolumes(ctl: SessionController): VolumeGetters {
  return React.useMemo(
    () => ({
      getInput: () => ctl.getInputVolume(),
      getOutput: () => ctl.getOutputVolume(),
    }),
    [ctl],
  );
}

const MODE: Record<OrbVisualState, OrbMode> = {
  idle: "idle",
  listening: "listening",
  talking: "talking",
  thinking: "thinking",
  muted: "muted",
  paused: "muted",
};

/**
 * The interviewer's orb. Talking follows Mira's output level, listening follows the candidate's mic
 * (with a ring), thinking turns faster; muted / paused desaturate.
 */
export function VoiceOrb({
  state,
  volumes,
  emphasis = false,
  className,
  seed = 7,
}: {
  state: OrbVisualState;
  volumes?: VolumeGetters;
  /** candidate is mid-turn: a little more lift on the listening ring */
  emphasis?: boolean;
  className?: string;
  seed?: number;
}) {
  return (
    <Orb
      mode={MODE[state]}
      getInputVolume={volumes?.getInput}
      getOutputVolume={volumes?.getOutput}
      emphasis={emphasis}
      seed={seed}
      className={cn("relative", className)}
    />
  );
}
