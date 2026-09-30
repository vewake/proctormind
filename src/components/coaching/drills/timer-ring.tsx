"use client";
import { formatSec } from "@/lib/coaching";
import { cn } from "@/lib/utils";

/**
 * Countdown-style ring for a timed take: one lap = the target length. Blurple while building up, green in
 * the target window (85–110 %), amber once over; time past the target draws a second, inner arc.
 * The soft halo breathes with the mic level.
 */
export function TimerRing({
  elapsed,
  target,
  level = 0,
  active = false,
  size = 184,
  caption,
}: {
  elapsed: number;
  target: number;
  level?: number;
  active?: boolean;
  size?: number;
  /** replaces the "of 1:00" line under the time */
  caption?: string;
}) {
  const stroke = 8;
  const r = size / 2 - stroke - 4;
  const inner = r - stroke - 4;
  const C = 2 * Math.PI * r;
  const Ci = 2 * Math.PI * inner;
  const p = Math.min(1, elapsed / target);
  const over = Math.max(0, elapsed - target);
  const overP = Math.min(1, over / target);
  const zone = elapsed < target * 0.85 ? "build" : elapsed <= target * 1.1 ? "zone" : "over";
  const color = zone === "build" ? "var(--accent)" : zone === "zone" ? "var(--success)" : "var(--warning)";
  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${formatSec(elapsed)} of a ${formatSec(target)} target${over > 0 ? `, ${Math.round(over)} seconds over` : ""}`}
    >
      <div
        aria-hidden
        className={cn("absolute inset-5 rounded-full bg-accent-soft transition-[transform,opacity] duration-150", !active && "opacity-0")}
        style={{ transform: `scale(${1 + Math.min(1, level) * 0.22})`, opacity: active ? 0.55 + Math.min(1, level) * 0.45 : 0 }}
      />
      <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="relative -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - p)}
          className="transition-[stroke-dashoffset,stroke] duration-200 ease-linear"
        />
        {over > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={inner}
            fill="none"
            stroke="var(--warning)"
            strokeOpacity={0.7}
            strokeWidth={4}
            strokeLinecap="round"
            strokeDasharray={Ci}
            strokeDashoffset={Ci * (1 - overP)}
            className="transition-[stroke-dashoffset] duration-200 ease-linear"
          />
        )}
      </svg>
      {/* target mark at 12 o'clock */}
      <span aria-hidden className="absolute top-[3px] left-1/2 h-3 w-0.5 -translate-x-1/2 rounded-full bg-fg-subtle" />
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-display-sm font-semibold tracking-[-0.03em] text-fg tabular-nums">{formatSec(elapsed)}</span>
        <span className={cn("text-caption font-medium tabular-nums", over > 0 ? "text-warning-fg" : "text-fg-subtle")}>
          {over > 0 ? `+${formatSec(over)} over` : (caption ?? `of ${formatSec(target)}`)}
        </span>
      </div>
    </div>
  );
}
