"use client";
import * as React from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** accessible name when `label` isn't plain text */
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * Apple-style segmented control with a sliding thumb.
 *
 * Semantics: a single choice is a `radiogroup` (the default — difficulty, duration, practice vs mock); pass
 * `semantics="tabs"` only when the options switch visible panels. Either way it has one tab stop and the arrow
 * keys move (and select) like native radios. `fullWidth` stretches it into equal columns (mobile, forms).
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = "md",
  fullWidth = false,
  semantics = "radio",
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentedOption<T>[];
  className?: string;
  size?: "sm" | "md" | "lg";
  fullWidth?: boolean;
  semantics?: "radio" | "tabs";
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  const id = React.useId();
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const tabs = semantics === "tabs";
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

  const move = (from: number, delta: number) => {
    if (enabled.length === 0) return;
    const at = Math.max(0, enabled.indexOf(from));
    const next = enabled[(at + delta + enabled.length) % enabled.length];
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const key = e.key;
    if (key === "ArrowRight" || key === "ArrowDown") move(i, 1);
    else if (key === "ArrowLeft" || key === "ArrowUp") move(i, -1);
    else if (key === "Home") move(enabled[0] ?? 0, 0);
    else if (key === "End") move(enabled[enabled.length - 1] ?? 0, 0);
    else return;
    e.preventDefault();
  };

  return (
    <div
      role={tabs ? "tablist" : "radiogroup"}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={cn(
        "rounded-full border border-line bg-surface-2 p-0.5",
        fullWidth ? "grid w-full auto-cols-fr grid-flow-col" : "inline-flex",
        className,
      )}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role={tabs ? "tab" : "radio"}
            aria-selected={tabs ? active : undefined}
            aria-checked={tabs ? undefined : active}
            aria-label={o.ariaLabel}
            disabled={o.disabled}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative min-w-0 cursor-pointer rounded-full font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40",
              size === "sm" ? "h-7 px-3 text-caption" : size === "lg" ? "h-10 px-4 text-body" : "h-8 px-4 text-small",
              active ? "text-fg" : "text-fg-muted hover:text-fg",
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-full bg-surface shadow-soft ring-1 ring-line"
                transition={{ type: "spring", bounce: 0.18, duration: 0.4 }}
              />
            )}
            <span className="relative z-10 inline-flex items-center justify-center gap-1.5">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
