import { cn } from "@/lib/utils";

/** Circular 0–100 score with the brand gradient. `gradientId` must be unique on the page. */
export function ScoreRing({
  value,
  size = 112,
  stroke = 9,
  gradientId,
  label,
  className,
}: {
  value: number;
  size?: number;
  stroke?: number;
  gradientId: string;
  label?: string;
  className?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" />
            <stop offset="55%" stopColor="#a855f7" />
            <stop offset="100%" stopColor="var(--orange)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[1.75em] leading-none font-semibold tracking-[-0.04em] tabular-nums">{v}</span>
        {label && <span className="mt-1 text-[11px] text-fg-subtle">{label}</span>}
      </div>
    </div>
  );
}
