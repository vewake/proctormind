"use client";
import * as React from "react";
import { motion } from "motion/react";
import { Check } from "@/components/icons";
import { cn } from "@/lib/utils";
import { STEPS } from "./steps";

export { STEPS, type StepId } from "./steps";

/** Horizontal stepper. Completed steps are clickable to go back. */
export function Stepper({
  current,
  maxReached,
  onSelect,
  className,
}: {
  current: number;
  maxReached: number;
  onSelect: (index: number) => void;
  className?: string;
}) {
  return (
    <nav aria-label="Setup progress" className={className}>
      <ol className="flex items-center gap-2">
        {STEPS.map((s, i) => {
          const done = i < current;
          const active = i === current;
          const reachable = i <= maxReached && !active;
          return (
            <li key={s.id} className="flex items-center gap-2">
              {i > 0 && (
                <span aria-hidden className="relative h-px w-6 overflow-hidden bg-line-strong lg:w-10">
                  <motion.span
                    className="absolute inset-0 origin-left bg-accent"
                    initial={false}
                    animate={{ scaleX: i <= current ? 1 : 0 }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  />
                </span>
              )}
              <button
                type="button"
                disabled={!reachable}
                onClick={() => onSelect(i)}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "group inline-flex items-center gap-2 rounded-full py-1 pr-2.5 pl-1 text-small font-medium transition-colors",
                  reachable ? "cursor-pointer hover:bg-surface-2" : "cursor-default",
                  active ? "text-fg" : done ? "text-fg-muted" : "text-fg-subtle",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full text-micro tabular-nums transition-all duration-300",
                    done && "bg-accent text-accent-fg",
                    active && "bg-fg text-canvas shadow-soft",
                    !done && !active && "border border-line-strong",
                  )}
                >
                  {done ? <Check weight="bold" className="size-3.5" aria-hidden /> : i + 1}
                </span>
                <span>{s.label}</span>
                {done && <span className="sr-only">(completed)</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Eyebrow + big heading + lead, with the heading focusable for step-change announcements. */
export function StepHeader({
  index,
  title,
  lead,
  headingRef,
  children,
}: {
  index: number;
  title: React.ReactNode;
  lead?: React.ReactNode;
  headingRef?: React.Ref<HTMLHeadingElement>;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-8 sm:mb-10">
      <p className="text-caption font-semibold tracking-[0.08em] text-accent uppercase">
        Step {index + 1} of {STEPS.length}
      </p>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mt-3 text-display-sm leading-[1.06] font-semibold tracking-[-0.035em] text-balance outline-none sm:text-display-lg"
      >
        {title}
      </h1>
      {lead && <p className="mt-3.5 max-w-[36rem] text-body-lg leading-relaxed text-pretty text-fg-muted">{lead}</p>}
      {children}
    </header>
  );
}

export function StepActions({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mt-10 flex flex-col-reverse gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between", className)}>
      {children}
    </div>
  );
}
