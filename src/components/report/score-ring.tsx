"use client";
import * as React from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { TONE_CLASSES, scoreTone, type ScoreTone } from "./format";

/**
 * Hero figure: a large animated ring with the score counting up in the middle. It wears the score band's
 * colour (same mapping as the readiness badge and the bars); the track is a lighter step of the same hue.
 */
export function ScoreRing({
  value,
  size = 176,
  stroke = 12,
  label = "Overall",
  tone,
  className,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
  tone?: ScoreTone;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const rawId = React.useId();
  const gradId = `ring-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const target = Math.max(0, Math.min(100, Math.round(value)));
  const color = TONE_CLASSES[tone ?? scoreTone(target)].stroke;
  const count = useMotionValue(reduce ? target : 0);
  const shown = useTransform(count, (v) => String(Math.round(v)));

  React.useEffect(() => {
    if (reduce) {
      count.set(target);
      return;
    }
    const controls = animate(count, target, { duration: 1.4, ease: [0.2, 0.7, 0.2, 1], delay: 0.15 });
    return () => controls.stop();
  }, [count, reduce, target]);

  return (
    <div
      role="img"
      aria-label={`${label} score ${target} out of 100`}
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: color }} />
            <stop offset="100%" style={{ stopColor: `color-mix(in oklab, ${color} 72%, var(--surface))` }} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          style={{ stroke: `color-mix(in oklab, ${color} 16%, transparent)` }}
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: reduce ? c * (1 - target / 100) : c }}
          animate={{ strokeDashoffset: c * (1 - target / 100) }}
          transition={{ duration: reduce ? 0 : 1.4, ease: [0.2, 0.7, 0.2, 1], delay: 0.15 }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
        <motion.span
          className="leading-none font-semibold tracking-[-0.045em] text-fg"
          style={{ fontSize: Math.round(size * 0.3) }}
        >
          {shown}
        </motion.span>
        <span className="mt-1.5 text-caption font-medium tracking-[0.06em] text-fg-muted uppercase">{label}</span>
      </div>
    </div>
  );
}
