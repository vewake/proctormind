"use client";
import * as React from "react";
import { motion } from "motion/react";
import { ArrowDown, Check, CircleCheck, Copy, Fire, Play, ShareNetwork } from "@/components/icons";
import { cn } from "@/lib/utils";
import { MicroLabel, Panel } from "./kit";
import { ease, inView, useCalmTransition } from "./motion-kit";

/*
 * Tiny visuals for the coaching cards. Each fits ~190 × 120 px (the narrowest md card) and simply centres in
 * the wider ones. Shown from md up; phones get the compact list instead.
 */

const PANEL = "w-full max-w-[17rem]";

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center p-3">{children}</div>;
}

/* ───────────── Pitch & re-record drills ───────────── */

const BEATS = [
  { label: "Hook", done: true },
  { label: "Present", done: true },
  { label: "Past", done: true },
  { label: "Future", done: false },
];

export function DrillsVisual() {
  const calm = useCalmTransition();
  return (
    <Frame>
      <Panel className={cn(PANEL, "p-2.5")}>
        <div className="flex items-center justify-between gap-2">
          <MicroLabel>Your pitch</MicroLabel>
          <span className="font-mono text-micro text-fg-muted tabular-nums">0:52 / 1:00</span>
        </div>
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3">
          <motion.div
            className="h-full rounded-full bg-accent"
            initial={{ width: "0%" }}
            whileInView={{ width: "87%" }}
            viewport={inView}
            transition={calm({ duration: 0.9, ease })}
          />
        </div>
        <ul className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-1">
          {BEATS.map((b) => (
            <li
              key={b.label}
              className={cn("flex items-center gap-1.5 text-micro", b.done ? "text-fg" : "text-fg-subtle")}
            >
              {b.done ? (
                <Check weight="bold" className="size-3 text-success-fg" />
              ) : (
                <span className="size-3 rounded-full border border-dashed border-line-strong" />
              )}
              {b.label}
            </li>
          ))}
        </ul>
      </Panel>
    </Frame>
  );
}

/* ───────────── Session replay ───────────── */

export function ReplayVisual() {
  const calm = useCalmTransition();
  return (
    <Frame>
      <Panel className={cn(PANEL, "p-2.5")}>
        <div className="grid grid-cols-2 gap-1.5">
          <div className="space-y-1 rounded-lg bg-surface-2/70 p-1.5 ring-1 ring-line">
            <span className="block h-1 w-3/4 rounded-full bg-fg-subtle/30" />
            <span className="ml-2 block h-1 w-2/3 rounded-full bg-accent/60" />
            <span className="ml-2 block h-1 w-1/2 rounded-full bg-fg-subtle/30" />
            <span className="block h-1 w-1/3 rounded-full bg-fg-subtle/30" />
          </div>
          <div className="space-y-1 rounded-lg bg-surface-2/70 p-1.5 ring-1 ring-line">
            <p className="flex items-center gap-1 text-micro leading-3 text-fg-subtle">
              <span className="size-1.5 rounded-full bg-accent" />
              Mira
            </p>
            <span className="block h-1 w-5/6 rounded-full bg-fg-subtle/30" />
            <p className="flex items-center gap-1 text-micro leading-3 text-fg-subtle">
              <span className="size-1.5 rounded-full bg-fg-subtle" />
              You
            </p>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-fg text-canvas">
            <Play weight="fill" className="size-2.5" />
          </span>
          <div className="relative h-1.5 flex-1 rounded-full bg-surface-3">
            <motion.span
              className="absolute inset-y-0 left-0 rounded-full bg-accent"
              initial={{ width: "0%" }}
              whileInView={{ width: "46%" }}
              viewport={inView}
              transition={calm({ duration: 1, ease, delay: 0.1 })}
            />
            <span className="absolute top-1/2 left-[46%] size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent" />
            <span className="absolute top-1/2 left-[78%] size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-warning" />
          </div>
          <span className="font-mono text-micro text-fg-subtle tabular-nums">14:32</span>
        </div>
      </Panel>
    </Frame>
  );
}

/* ───────────── Resume coach ───────────── */

export function ResumeCoachVisual() {
  const calm = useCalmTransition();
  return (
    <Frame>
      <Panel className={cn(PANEL, "p-2.5")}>
        <p className="truncate text-caption text-fg-subtle line-through decoration-fg-subtle/50">
          Worked on the payments API
        </p>
        <ArrowDown weight="bold" className="my-1 size-3 text-accent" />
        <motion.p
          initial={{ opacity: 0, y: 4 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={inView}
          transition={calm({ duration: 0.45, ease, delay: 0.25 })}
          className="border-l-2 border-accent pl-2 text-caption text-pretty text-fg"
        >
          Made payment retries safe, so no order is charged twice
        </motion.p>
      </Panel>
    </Frame>
  );
}

/* ───────────── Shareable report ───────────── */

const INCLUDE = [
  { label: "Your name", on: true },
  { label: "Your code", on: true },
  { label: "What was said", on: false },
];

export function ShareVisual() {
  return (
    <Frame>
      <Panel className={cn(PANEL, "p-2.5")}>
        <div className="flex items-center gap-1.5 rounded-lg bg-surface-2 px-2 py-1 ring-1 ring-line">
          <ShareNetwork weight="bold" className="size-3 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate text-micro text-fg">Read-only link</span>
          <span className="inline-flex items-center gap-1 text-micro font-medium text-fg-muted">
            <Copy weight="bold" className="size-3" />
            Copy
          </span>
        </div>
        <ul className="mt-2 space-y-1">
          {INCLUDE.map((x) => (
            <li key={x.label} className="flex items-center justify-between gap-2 text-micro text-fg-muted">
              {x.label}
              <span
                className={cn(
                  "relative inline-block h-3 w-5 shrink-0 rounded-full transition-colors",
                  x.on ? "bg-accent" : "bg-surface-3 ring-1 ring-line",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 size-2 rounded-full bg-white shadow-soft",
                    x.on ? "right-0.5" : "left-0.5",
                  )}
                />
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </Frame>
  );
}

/* ───────────── Streaks & progress ───────────── */

const WEEK = ["M", "T", "W", "T", "F", "S", "S"];
const DONE_DAYS = 5;

export function StreakVisual() {
  const calm = useCalmTransition();
  return (
    <Frame>
      <Panel className={cn(PANEL, "p-2.5")}>
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-baseline gap-1.5">
            <Fire weight="fill" className="size-4 self-center text-orange" />
            <span className="text-title-sm leading-none font-semibold tracking-[-0.03em] text-fg tabular-nums">
              {DONE_DAYS}
            </span>
            <span className="text-micro text-fg-muted">day streak</span>
          </p>
          <span className="text-micro text-fg-subtle">Best 12</span>
        </div>
        <ol className="mt-2.5 grid grid-cols-7 gap-1">
          {WEEK.map((d, i) => (
            <li key={i} className="flex flex-col items-center gap-1">
              <span className="text-micro leading-3 text-fg-subtle">{d}</span>
              <motion.span
                initial={{ opacity: 0, scale: 0.6 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={inView}
                transition={calm({ duration: 0.3, ease, delay: 0.1 + i * 0.06 })}
                className={cn(
                  "size-3 rounded-full",
                  i < DONE_DAYS ? "bg-orange" : "border border-dashed border-line-strong",
                  i === DONE_DAYS - 1 && "ring-2 ring-orange/30",
                )}
              />
            </li>
          ))}
        </ol>
        <p className="mt-2.5 flex items-center gap-1 text-micro text-fg-muted">
          <CircleCheck weight="fill" className="size-3 text-success-fg" />
          Today&rsquo;s challenge done
        </p>
      </Panel>
    </Frame>
  );
}
