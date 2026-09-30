import "server-only";
import { z } from "zod";
import { DRILL_MAX_CHARS, DRILL_MAX_SEC, DRILL_MIN_SEC } from "@/lib/coaching";

/** Request validation for the coaching routes (bounds keep stored metrics sane). */

const bounded = (lo: number, hi: number) => z.number().finite().min(lo).max(hi);

export const VoiceMetricsSchema = z.object({
  durationSec: bounded(0, 3600),
  speechSec: bounded(0, 3600),
  wordCount: bounded(0, 20_000).int(),
  wordsPerMinute: bounded(0, 600),
  fillerCount: bounded(0, 5000).int(),
  pauseCount: bounded(0, 5000).int(),
  longPauseCount: bounded(0, 5000).int(),
  meanPauseSec: bounded(0, 600),
  pitchMeanHz: bounded(0, 2000).nullable(),
  pitchStdHz: bounded(0, 2000).nullable(),
  confidence: bounded(0, 1),
  hesitation: bounded(0, 1),
});

export const DrillSubmitSchema = z.object({
  kind: z.enum(["pitch", "rerecord"]),
  ref: z.string().trim().min(1).max(100),
  transcript: z.string().trim().min(1, "We didn't catch anything — try again").max(DRILL_MAX_CHARS, "That take is too long"),
  durationSec: bounded(DRILL_MIN_SEC, DRILL_MAX_SEC),
  voice: VoiceMetricsSchema.nullable(),
});

export const DrillListQuery = z.object({
  kind: z.enum(["pitch", "rerecord"]),
  ref: z.string().trim().min(1).max(100).optional(),
});

export const ResumeCoachSchema = z.object({
  regenerate: z.boolean().optional(),
});
