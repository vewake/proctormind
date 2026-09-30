import {
  CircleCheck,
  Eye,
  Flag,
  Gauge,
  Lightbulb,
  Play,
  Question,
  SkipForward,
  Timer,
  type IconType,
} from "@/components/icons";
import type { ReplayMarker, ReplayMoment } from "@/lib/coaching";

export const INTERVIEWER_NAME = "Mira";

export const MOMENT_ICON: Record<ReplayMoment["kind"], IconType> = {
  silence: Timer,
  complexity: Gauge,
  clarifying: Question,
  first_green: CircleCheck,
  hint: Lightbulb,
  solution: Eye,
  skipped: SkipForward,
};

export const MARKER_ICON: Record<ReplayMarker["kind"], IconType> = { run: Play, submit: Flag };

/** tone → classes: [dot/fill, soft background + text] */
export const MOMENT_TONE: Record<ReplayMoment["tone"], { dot: string; chip: string }> = {
  good: { dot: "bg-success", chip: "bg-success-soft text-success-fg" },
  warn: { dot: "bg-warning", chip: "bg-warning-soft text-warning-fg" },
  info: { dot: "bg-info", chip: "bg-info-soft text-info-fg" },
};

export const MARKER_TONE: Record<ReplayMarker["tone"], string> = {
  success: "bg-success",
  danger: "bg-danger",
  neutral: "bg-fg-subtle",
};

/** ms → "m:ss" */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
