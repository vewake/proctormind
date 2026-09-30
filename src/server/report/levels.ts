import "server-only";
import { EXPERIENCE_LEVELS, type ExperienceLevel } from "@/lib/types";

/**
 * The ability (θ) range that corresponds to "interview-ready" for a given experience level, on the same
 * scale as the IRT engine (item difficulty b = difficulty − 3, so θ ≈ 0 is a typical medium question).
 */
const BANDS: Record<ExperienceLevel, [number, number]> = {
  student: [-0.5, 0.25],
  new_grad: [0, 0.75],
  junior: [0.25, 1],
  mid: [0.75, 1.5],
  senior: [1.25, 2],
};

export function targetBandFor(level: ExperienceLevel | null | undefined): {
  low: number;
  high: number;
  label: string;
} {
  const key: ExperienceLevel = level && level in BANDS ? level : "new_grad";
  const [low, high] = BANDS[key];
  return { low, high, label: EXPERIENCE_LEVELS[key] };
}
