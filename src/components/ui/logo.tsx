import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * ProctorMind mark: a voice (the dot) and two sound waves — "the assessment that listens".
 * One gradient tile, one glyph; reads cleanly down to a 16 px favicon.
 */
export function LogoMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7 shrink-0", className)} aria-hidden>
      <defs>
        <linearGradient id={`pm-bg-${id}`} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6D5DFC" />
          <stop offset="1" stopColor="#9B5CF6" />
        </linearGradient>
        <linearGradient id={`pm-sheen-${id}`} x1="16" y1="0" x2="16" y2="18" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#pm-bg-${id})`} />
      <rect width="32" height="32" rx="9" fill={`url(#pm-sheen-${id})`} />
      <circle cx="11.5" cy="16" r="4.25" fill="#fff" />
      <path d="M16.85 10.06a8 8 0 0 1 0 11.88" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path
        d="M20.34 7.16a12.5 12.5 0 0 1 0 17.68"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="text-lead font-semibold tracking-[-0.035em]">ProctorMind</span>
    </span>
  );
}
