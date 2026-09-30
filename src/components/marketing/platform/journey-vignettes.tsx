"use client";
import * as React from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  CircleAlert,
  CircleCheck,
  InfinityIcon,
  Lock,
  RotateCcw,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import { Caret, LiveDot, Orb, Waveform } from "../orb";
import { MicroLabel, Panel } from "./kit";
import { ease, inView, useCalmTransition } from "./motion-kit";

/*
 * Small, static-by-default UI snapshots for the four journey stages. Each one fits a 208 px tall area and
 * stays legible from ~280 px wide (phones) up to ~520 px (desktop cards), where it simply centres.
 */

const PANEL = "w-full max-w-[22rem]";

/* ───────────────────────── 1 · Plan ───────────────────────── */

const TASKS = [
  { label: "Graphs", detail: "weak topic", min: 20, done: true },
  { label: "Review 2 missed questions", detail: null, min: 10, done: false },
] as const;

/** Readiness now (solid) and projected for interview day (faint). */
function ReadinessDial({ now, projected, size = 64 }: { now: number; projected: number; size?: number }) {
  const calm = useCalmTransition();
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const mid = size / 2;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={mid} cy={mid} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle
          cx={mid}
          cy={mid}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeOpacity={0.25}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(projected / 100) * c} ${c}`}
        />
        <motion.circle
          cx={mid}
          cy={mid}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          whileInView={{ strokeDashoffset: c * (1 - now / 100) }}
          viewport={inView}
          transition={calm({ duration: 1.1, ease })}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-small font-semibold tracking-[-0.02em] text-fg tabular-nums">
        {now}%
      </span>
    </div>
  );
}

export function PlanVignette() {
  const calm = useCalmTransition();
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Panel className={cn(PANEL, "p-3.5")}>
        <div className="flex items-center justify-between gap-2">
          <MicroLabel>Prep plan</MicroLabel>
          <span className="inline-flex items-center gap-1 text-micro text-fg-muted">
            <CalendarDays weight="bold" className="size-3" />
            Interview in 18 days
          </span>
        </div>

        <div className="mt-3 flex items-center gap-3.5">
          <ReadinessDial now={64} projected={86} />
          <div className="min-w-0">
            <p className="text-small text-fg">
              <span className="font-semibold tabular-nums">86%</span> by interview day
            </p>
            <p className="text-micro text-fg-subtle">64% ready today</p>
            <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-px text-micro font-medium text-success-fg">
              <CircleCheck weight="fill" className="size-3" />
              On track
            </span>
          </div>
        </div>

        <div className="mt-2.5 border-t border-line pt-2.5">
          <div className="flex items-center justify-between">
            <MicroLabel>Today</MicroLabel>
            <span className="font-mono text-micro text-fg-subtle tabular-nums">30m</span>
          </div>
          <ul className="mt-1.5 space-y-1">
            {TASKS.map((t, i) => (
              <motion.li
                key={t.label}
                initial={{ opacity: 0, y: 4 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={inView}
                transition={calm({ duration: 0.4, ease, delay: 0.5 + i * 0.12 })}
                className="flex items-center gap-2 text-caption"
              >
                <span
                  className={cn(
                    "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[5px]",
                    t.done ? "bg-accent text-accent-fg" : "ring-1 ring-line-strong",
                  )}
                >
                  {t.done && <Check weight="bold" className="size-2.5" />}
                </span>
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    t.done ? "text-fg-subtle line-through decoration-fg-subtle/40" : "text-fg",
                  )}
                >
                  {t.label}
                  {t.detail && <span className="text-fg-subtle"> · {t.detail}</span>}
                </span>
                <span className="font-mono text-micro text-fg-subtle tabular-nums">{t.min}m</span>
              </motion.li>
            ))}
          </ul>
        </div>
      </Panel>
    </div>
  );
}

/* ───────────────────────── 2 · Practice ───────────────────────── */

const LEVELS = ["Easy", "Medium", "Hard", "Adaptive"] as const;

function Rung({
  state,
  label,
  delay,
  last = false,
  children,
}: {
  state: "open" | "next" | "locked";
  label: string;
  delay: number;
  last?: boolean;
  children: React.ReactNode;
}) {
  const calm = useCalmTransition();
  return (
    <motion.li
      initial={{ opacity: 0, y: 4 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={inView}
      transition={calm({ duration: 0.4, ease, delay })}
      className="relative flex gap-2.5"
    >
      {!last && <span className="absolute top-4 -bottom-2.5 left-[5.5px] w-px bg-line-strong" />}
      <span className="mt-[2px] inline-flex size-3 shrink-0 items-center justify-center">
        {state === "open" && <span className="size-3 rounded-full bg-accent" />}
        {state === "next" && <span className="size-3 rounded-full border-2 border-accent bg-surface" />}
        {state === "locked" && <Lock weight="bold" className="size-3 text-fg-subtle" />}
      </span>
      {state === "open" ? (
        <div className="min-w-0 flex-1">
          <p className="text-micro font-semibold text-accent">{label}</p>
          <p className="mt-0.5 text-caption text-pretty text-fg">{children}</p>
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <p className={cn("text-micro font-semibold", state === "next" ? "text-fg" : "text-fg-subtle")}>{label}</p>
          <span className="truncate text-micro text-fg-subtle">{children}</span>
        </div>
      )}
    </motion.li>
  );
}

export function PracticeVignette() {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Panel className={cn(PANEL, "p-3.5")}>
        <div className="flex items-center justify-between gap-2">
          <MicroLabel>Practice · Graphs</MicroLabel>
          <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-px text-micro font-medium text-success-fg">
            <InfinityIcon weight="bold" className="size-3" />
            No timer
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-4 rounded-full bg-surface-2 p-0.5 ring-1 ring-line">
          {LEVELS.map((l) => (
            <span
              key={l}
              className={cn(
                "truncate rounded-full py-1 text-center text-micro font-medium",
                l === "Adaptive" ? "bg-surface text-fg shadow-soft ring-1 ring-line" : "text-fg-muted",
              )}
            >
              {l}
            </span>
          ))}
        </div>

        <ol className="mt-3 space-y-2.5">
          <Rung state="open" label="Hint 1" delay={0.3}>
            Mark each node as visited, or a cycle sends you round forever.
          </Rung>
          <Rung state="next" label="Hint 2" delay={0.45}>
            <span className="rounded-full border border-line-strong px-2 py-px font-medium text-fg">Next hint</span>
          </Rung>
          <Rung state="locked" label="Solution" delay={0.6} last>
            After a hint or a submit
          </Rung>
        </ol>
      </Panel>
    </div>
  );
}

/* ───────────────────────── 3 · Interview ───────────────────────── */

export function InterviewVignette() {
  const calm = useCalmTransition();
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Panel className={cn(PANEL, "overflow-hidden")}>
        <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
          <Orb size={26} active />
          <div className="min-w-0 flex-1">
            <p className="text-small leading-4 font-semibold text-fg">Mira</p>
            <p className="text-micro text-fg-muted">Speaking</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2 py-0.5 text-micro font-medium text-success-fg">
            <LiveDot />
            <span className="font-mono tabular-nums">32:10</span>
          </span>
        </div>

        <div className="flex flex-col gap-2 px-3.5 py-3">
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={inView}
            transition={calm({ duration: 0.45, ease, delay: 0.1 })}
            className="max-w-[88%] self-start rounded-2xl rounded-tl-md bg-surface-2 px-3 py-2 text-caption text-fg ring-1 ring-line"
          >
            Why a heap here, instead of sorting the whole list?
          </motion.p>
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={inView}
            transition={calm({ duration: 0.45, ease, delay: 0.45 })}
            className="max-w-[88%] self-end rounded-2xl rounded-tr-md bg-accent-solid px-3 py-2 text-caption text-white"
          >
            I only need the top k, so a heap keeps it at n log k
            <Caret className="bg-white/80" />
          </motion.p>
        </div>

        <div className="flex items-center gap-2 border-t border-line px-3.5 py-2 text-micro text-fg-subtle">
          <Waveform bars={16} className="h-3.5 text-accent" barClassName="w-[2px]" />
          Live captions
        </div>
      </Panel>
    </div>
  );
}

/* ───────────────────────── 4 · Improve ───────────────────────── */

/** Where each question ends on the session timeline (0..1), and the two annotated moments. */
const BOUNDARIES = [0.34, 0.72];
const PLAYHEAD = 0.62;

export function ImproveVignette() {
  const calm = useCalmTransition();
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Panel className={cn(PANEL, "p-3.5")}>
        <div className="flex items-center justify-between gap-2">
          <MicroLabel>Report · Technical</MicroLabel>
          <span className="inline-flex items-baseline gap-1 text-micro text-fg-muted">
            <span className="text-small font-semibold text-fg tabular-nums">76</span>
            understanding
          </span>
        </div>

        {/* session timeline: played part, question boundaries, a good moment and a slip */}
        <div className="relative mt-3.5 h-3">
          <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-surface-3" />
          <motion.span
            className="absolute top-1/2 left-0 h-1.5 -translate-y-1/2 rounded-full bg-accent"
            initial={{ width: "0%" }}
            whileInView={{ width: `${PLAYHEAD * 100}%` }}
            viewport={inView}
            transition={calm({ duration: 1, ease, delay: 0.15 })}
          />
          {BOUNDARIES.map((b) => (
            <span key={b} className="absolute top-1/2 h-1.5 w-[3px] -translate-y-1/2 bg-surface" style={{ left: `${b * 100}%` }} />
          ))}
          <span
            className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-success ring-2 ring-surface"
            style={{ left: "18%" }}
          />
          <span
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-warning shadow-soft ring-2 ring-surface"
            style={{ left: `${PLAYHEAD * 100}%` }}
          />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={inView}
          transition={calm({ duration: 0.45, ease, delay: 0.6 })}
          className="mt-3 rounded-xl bg-surface-2/70 p-2.5 ring-1 ring-line"
        >
          <div className="flex items-start gap-2">
            <span className="mt-px font-mono text-micro text-fg-subtle tabular-nums">27:05</span>
            <div className="min-w-0">
              <p className="text-caption text-pretty text-fg">&ldquo;Each lookup is constant, so the whole thing is O(n).&rdquo;</p>
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-px text-micro font-medium text-warning-fg">
                <CircleAlert weight="fill" className="size-3" />
                Measured O(n²)
              </span>
            </div>
          </div>
        </motion.div>

        <div className="mt-2.5 flex items-center justify-between gap-2 text-micro">
          <span className="inline-flex items-center gap-1 text-fg-subtle">
            <RotateCcw weight="bold" className="size-3" />
            Added to review
          </span>
          <span className="inline-flex items-center gap-0.5 font-medium text-accent">
            Learn from this
            <ArrowRight weight="bold" className="size-3" />
          </span>
        </div>
      </Panel>
    </div>
  );
}
