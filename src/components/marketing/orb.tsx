import { cn } from "@/lib/utils";
import styles from "./marketing.module.css";

/** The interviewer's glowing gradient orb. `active` = speaking (breathes + brighter halo). */
export function Orb({ size = 44, active = false, className }: { size?: number; active?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("relative inline-block shrink-0", active && styles.orbActive, className)}
      style={{ width: size, height: size }}
    >
      <span className={styles.orbHalo} />
      <span className={styles.orb}>
        <span className={styles.orbSwirl} />
        <span className={styles.orbGloss} />
      </span>
    </span>
  );
}

/** Deterministic pseudo-random bar heights so server and client render the same markup. */
const PATTERN = [0.55, 0.9, 0.4, 1, 0.7, 0.35, 0.85, 0.6, 0.95, 0.45, 0.75, 0.5, 0.88, 0.38, 0.66, 0.92, 0.48, 0.8];

/** Animated voice waveform (CSS only). */
export function Waveform({
  bars = 18,
  active = true,
  className,
  barClassName,
}: {
  bars?: number;
  active?: boolean;
  className?: string;
  barClassName?: string;
}) {
  return (
    <span aria-hidden className={cn("inline-flex h-6 items-center gap-[3px]", className)}>
      {Array.from({ length: bars }, (_, i) => {
        const h = PATTERN[i % PATTERN.length];
        return (
          <span
            key={i}
            className={cn("w-[3px] rounded-full bg-current", styles.bar, active && styles.barActive, barClassName)}
            style={{
              height: `${Math.round(h * 100)}%`,
              animationDelay: `${(i * 97) % 700}ms`,
              animationDuration: `${900 + ((i * 131) % 500)}ms`,
            }}
          />
        );
      })}
    </span>
  );
}

export function LiveDot({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("inline-block size-1.5 rounded-full bg-success", styles.liveDot, className)} />
  );
}

export function Caret({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("ml-px inline-block h-[1.1em] w-[2px] translate-y-[0.18em] bg-accent", styles.caret, className)}
    />
  );
}
