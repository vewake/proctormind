"use client";
import * as React from "react";
import { motion } from "motion/react";
import { ArrowDown, Camera, CircleCheck, ClipboardPaste, EyeOff } from "@/components/icons";
import { LANGUAGE_LABELS, LANGUAGES } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Caret, Orb, Waveform } from "./orb";
import { ScoreRing } from "./score-ring";

const inView = { once: true, margin: "0px 0px -60px 0px" } as const;
const ease = [0.2, 0.7, 0.2, 1] as const;

/* ───────────────────────── Live voice interviewer ───────────────────────── */

export function VoiceVignette() {
  return (
    <div className="flex h-full flex-col justify-center gap-5 p-5 sm:flex-row sm:items-center sm:gap-8 sm:p-8">
      <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:gap-3">
        <Orb size={68} active />
        <div className="sm:text-center">
          <p className="text-[13px] font-semibold text-fg">Mira</p>
          <p className="text-[11.5px] text-fg-muted">Speaking</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={inView}
          transition={{ duration: 0.5, ease }}
          className="max-w-sm self-start rounded-2xl rounded-tl-md bg-surface px-3.5 py-2.5 text-[13px] leading-snug text-fg shadow-soft ring-1 ring-line"
        >
          Before you optimize, where does your first version spend its time?
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={inView}
          transition={{ duration: 0.5, ease, delay: 0.35 }}
          className="flex max-w-sm flex-col items-end gap-2 self-end"
        >
          <p className="rounded-2xl rounded-tr-md bg-accent px-3.5 py-2.5 text-[13px] leading-snug text-accent-fg">
            In the nested loop. It compares every pair, so it&rsquo;s quadratic
            <Caret className="bg-accent-fg/80" />
          </p>
          <span className="inline-flex items-center gap-2 text-[11px] text-fg-subtle">
            <Waveform bars={14} className="h-4 text-accent" barClassName="w-[2px]" />
            Transcribing live
          </span>
        </motion.div>
      </div>
    </div>
  );
}

/* ───────────────────────── Resume-conditioned questions ───────────────────────── */

const SKILLS = [
  { name: "Node.js", hit: false },
  { name: "PostgreSQL", hit: false },
  { name: "Redis", hit: true },
  { name: "REST APIs", hit: false },
];

export function ResumeVignette() {
  return (
    <div className="flex h-full flex-col justify-center gap-2 p-5">
      <div className="rounded-2xl bg-surface p-3.5 shadow-soft ring-1 ring-line">
        <p className="text-[10.5px] font-medium tracking-wide text-fg-subtle uppercase">From your resume</p>
        <p className="mt-1 text-[13px] font-semibold tracking-[-0.01em]">Campus Eats · order service</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {SKILLS.map((s, i) => (
            <motion.span
              key={s.name}
              initial={{ opacity: 0, scale: 0.9 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={inView}
              transition={{ duration: 0.35, ease, delay: 0.08 * i }}
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                s.hit ? "bg-accent text-accent-fg" : "bg-surface-2 text-fg-muted",
              )}
            >
              {s.name}
            </motion.span>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 pl-4 text-[11px] text-fg-subtle">
        <span className="h-5 w-px bg-gradient-to-b from-line-strong to-accent" />
        <ArrowDown weight="bold" className="size-3 text-accent" aria-hidden />
        Reframed for you
      </div>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={inView}
        transition={{ duration: 0.5, ease, delay: 0.45 }}
        className="rounded-2xl bg-surface p-3.5 shadow-lift ring-1 ring-accent/30"
      >
        <p className="text-[13px] font-semibold tracking-[-0.01em]">LRU cache for menu lookups</p>
        <p className="mt-1 text-[12px] leading-snug text-fg-muted">
          Your service caches menus in Redis. Implement an LRU cache with O(1) get and put.
        </p>
      </motion.div>
    </div>
  );
}

/* ───────────────────────── Adaptive difficulty (IRT) ───────────────────────── */

// θ after each item (k = 0 is the prior), with the posterior half-width shrinking as evidence accrues.
const THETA = [0, 0.6, 0.3, 0.8, 1.1, 0.85, 0.97, 0.9];
const BAND = [1.25, 1.0, 0.85, 0.7, 0.55, 0.45, 0.37, 0.3];
const CORRECT = [true, false, true, true, false, true, false];
const ix = (k: number) => 16 + k * (228 / 7);
const iy = (theta: number) => 112 - ((theta + 1) / 3.5) * 100;

export function IrtVignette() {
  const line = THETA.map((th, k) => `${k === 0 ? "M" : "L"}${ix(k).toFixed(1)} ${iy(th).toFixed(1)}`).join(" ");
  const upper = THETA.map((th, k) => `${k === 0 ? "M" : "L"}${ix(k).toFixed(1)} ${iy(th + BAND[k]).toFixed(1)}`).join(
    " ",
  );
  const lower = THETA.map((th, k) => `L${ix(k).toFixed(1)} ${iy(th - BAND[k]).toFixed(1)}`)
    .reverse()
    .join(" ");

  return (
    <div className="flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10.5px] font-medium tracking-wide text-fg-subtle uppercase">Your level</p>
          <p className="mt-0.5 text-[13px] font-medium text-fg">
            Medium <span className="text-fg-subtle">→</span> Hard
          </p>
        </div>
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
          Next: harder
        </span>
      </div>
      <svg viewBox="0 0 260 124" className="mt-2 w-full flex-1" aria-hidden>
        {[0, 1, 2].map((g) => (
          <line key={g} x1="16" x2="244" y1={iy(g)} y2={iy(g)} stroke="var(--line)" strokeDasharray="2 4" />
        ))}
        <motion.path
          d={`${upper} ${lower} Z`}
          fill="var(--accent-soft)"
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={inView}
          transition={{ duration: 0.8, ease }}
        />
        <motion.path
          d={line}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          whileInView={{ pathLength: 1 }}
          viewport={inView}
          transition={{ duration: 1.4, ease }}
        />
        {THETA.slice(1).map((th, i) => (
          <motion.circle
            key={i}
            cx={ix(i + 1)}
            cy={iy(th)}
            r="4"
            fill={CORRECT[i] ? "var(--accent)" : "var(--surface)"}
            stroke={CORRECT[i] ? "var(--surface)" : "var(--accent)"}
            strokeWidth="2"
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={inView}
            transition={{ duration: 0.3, delay: 0.2 + i * 0.16 }}
          />
        ))}
        <circle cx={ix(0)} cy={iy(0)} r="3" fill="var(--fg-subtle)" />
      </svg>
      <div className="mt-1 flex items-center gap-4 text-[11px] text-fg-subtle">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-accent" />
          Correct
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full border-[1.5px] border-accent" />
          Missed
        </span>
        <span className="ml-auto">questions →</span>
      </div>
    </div>
  );
}

/* ───────────────────────── Sandbox + measured complexity ───────────────────────── */

const X0 = 30;
const X1 = 308;
const Y0 = 140;
const Y1 = 16;
const cx = (n: number) => X0 + (n / 16000) * (X1 - X0);
const cy = (ms: number) => Y0 - (ms / 200) * (Y0 - Y1);
const NS = [1000, 2000, 4000, 8000, 16000];
const LINEAR = NS.map((n) => (n / 1000) * 6.02);
const QUAD = NS.slice(0, 4).map((n) => 2 * (n / 1000) ** 2);

export function ComplexityVignette() {
  const linear = `M${cx(1000)} ${cy(LINEAR[0])} L${cx(16000)} ${cy(LINEAR[4])}`;
  const quadPts: string[] = [];
  for (let n = 1000; n <= 10000; n += 250) {
    quadPts.push(`${quadPts.length ? "L" : "M"}${cx(n).toFixed(1)} ${cy(2 * (n / 1000) ** 2).toFixed(1)}`);
  }

  return (
    <div className="flex h-full flex-col gap-4 p-5 sm:flex-row sm:p-6">
      <div className="min-w-0 flex-1">
        <svg viewBox="0 0 320 170" className="h-full w-full" aria-hidden>
          <defs>
            <clipPath id="pm-cx-clip">
              <rect x={X0} y={Y1} width={X1 - X0} height={Y0 - Y1} />
            </clipPath>
          </defs>
          {[50, 100, 150].map((v) => (
            <line key={v} x1={X0} x2={X1} y1={cy(v)} y2={cy(v)} stroke="var(--line)" />
          ))}
          <line x1={X0} x2={X1} y1={Y0} y2={Y0} stroke="var(--line-strong)" />
          <text x={X0} y="10" fontSize="9.5" fill="var(--fg-subtle)">
            runtime
          </text>
          <text x={X0} y="158" fontSize="9.5" fill="var(--fg-subtle)">
            input size n
          </text>
          <text x={cx(8000)} y="158" fontSize="9.5" fill="var(--fg-subtle)" textAnchor="middle">
            8k
          </text>
          <text x={X1} y="158" fontSize="9.5" fill="var(--fg-subtle)" textAnchor="end">
            16k
          </text>

          <g clipPath="url(#pm-cx-clip)">
            <motion.path
              d={quadPts.join(" ")}
              fill="none"
              stroke="var(--orange)"
              strokeWidth="2"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              whileInView={{ pathLength: 1 }}
              viewport={inView}
              transition={{ duration: 1.2, ease, delay: 0.2 }}
            />
          </g>
          <motion.path
            d={linear}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            whileInView={{ pathLength: 1 }}
            viewport={inView}
            transition={{ duration: 1.2, ease }}
          />
          {QUAD.map((v, i) => (
            <circle
              key={`q${i}`}
              cx={cx(NS[i])}
              cy={cy(v)}
              r="3.5"
              fill="var(--orange)"
              stroke="var(--surface)"
              strokeWidth="2"
            />
          ))}
          {LINEAR.map((v, i) => (
            <circle
              key={`l${i}`}
              cx={cx(NS[i])}
              cy={cy(v)}
              r="3.5"
              fill="var(--accent)"
              stroke="var(--surface)"
              strokeWidth="2"
            />
          ))}

          {/* direct labels — text in ink, color carried by the swatch */}
          <g transform={`translate(${cx(10000) - 10} 28)`}>
            <text fontSize="10" fill="var(--fg-muted)" textAnchor="end">
              Brute force · O(n²)
            </text>
            <rect width="8" height="2.5" x="-106" y="-4" rx="1.25" fill="var(--orange)" />
          </g>
          <g transform={`translate(${X1} ${cy(LINEAR[4]) - 12})`}>
            <text fontSize="10" fill="var(--fg-muted)" textAnchor="end">
              Your solution · O(n)
            </text>
            <rect width="8" height="2.5" x="-112" y="-4" rx="1.25" fill="var(--accent)" />
          </g>
        </svg>
      </div>

      <div className="flex shrink-0 flex-col justify-between gap-3 sm:w-[210px]">
        <div className="rounded-2xl bg-surface p-3.5 font-mono text-[11px] leading-[1.8] text-fg-muted shadow-soft ring-1 ring-line">
          <p className="flex justify-between">
            <span className="text-fg">hidden tests</span>
            <span className="text-success-fg">12/12</span>
          </p>
          <p className="flex justify-between">
            <span>n = 1,000</span>
            <span className="tabular-nums">6.0 ms</span>
          </p>
          <p className="flex justify-between">
            <span>n = 16,000</span>
            <span className="tabular-nums">96.3 ms</span>
          </p>
          <p className="flex justify-between">
            <span>16× input</span>
            <span className="tabular-nums">16.0× time</span>
          </p>
          <p className="mt-1 flex justify-between border-t border-line pt-1.5">
            <span className="text-fg">growth</span>
            <span className="text-accent">O(n)</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {LANGUAGES.map((l) => LANGUAGE_LABELS[l]).map((c) => (
            <span
              key={c}
              className="rounded-full border border-line bg-surface px-2 py-0.5 text-[10.5px] text-fg-muted"
            >
              {c}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Understanding score ───────────────────────── */

const PARTS = [
  { label: "Code", value: 88 },
  { label: "Explanation", value: 79 },
  { label: "Voice", value: 74 },
];

export function UnderstandingVignette() {
  return (
    <div className="flex h-full items-center gap-5 p-5">
      <ScoreRing value={81} size={104} stroke={9} gradientId="pm-understanding-ring" label="understanding" />
      <div className="min-w-0 flex-1 space-y-3">
        {PARTS.map((p, i) => (
          <div key={p.label}>
            <div className="flex items-baseline justify-between text-[12px]">
              <span className="text-fg-muted">{p.label}</span>
              <span className="font-mono text-fg tabular-nums">{p.value}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
              <motion.div
                className="h-full rounded-full bg-accent"
                initial={{ width: 0 }}
                whileInView={{ width: `${p.value}%` }}
                viewport={inView}
                transition={{ duration: 0.9, ease, delay: 0.1 + i * 0.12 }}
              />
            </div>
          </div>
        ))}
        <p className="text-[10.5px] text-fg-subtle">Code, explanation and voice, combined</p>
      </div>
    </div>
  );
}

/* ───────────────────────── Voice confidence ───────────────────────── */

const METERS = [
  { label: "Pace", value: "142 wpm", pos: 0.52, band: [0.33, 0.67] },
  { label: "Pauses", value: "0.6 s avg", pos: 0.3, band: [0.15, 0.45] },
  { label: "Fillers", value: "2 / min", pos: 0.2, band: [0, 0.3] },
  { label: "Pitch", value: "steady", pos: 0.56, band: [0.35, 0.75] },
] as const;

export function VoiceMetricsVignette() {
  return (
    <div className="flex h-full flex-col justify-center gap-3.5 p-5">
      {METERS.map((m, i) => (
        <div key={m.label}>
          <div className="flex items-baseline justify-between text-[12px]">
            <span className="text-fg-muted">{m.label}</span>
            <span className="font-mono text-fg tabular-nums">{m.value}</span>
          </div>
          <div className="relative mt-1.5 h-1.5 rounded-full bg-surface-3">
            <span
              className="absolute inset-y-0 rounded-full bg-accent-soft ring-1 ring-accent/20"
              style={{ left: `${m.band[0] * 100}%`, width: `${(m.band[1] - m.band[0]) * 100}%` }}
            />
            <motion.span
              className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent shadow-soft"
              initial={{ left: "0%", opacity: 0 }}
              whileInView={{ left: `${m.pos * 100}%`, opacity: 1 }}
              viewport={inView}
              transition={{ type: "spring", stiffness: 90, damping: 16, delay: 0.1 + i * 0.1 }}
            />
          </div>
        </div>
      ))}
      <p className="text-[10.5px] text-fg-subtle">Shaded band: your comfortable range</p>
    </div>
  );
}

/* ───────────────────────── Integrity signals ───────────────────────── */

const EVENTS = [
  { at: "04:12", icon: EyeOff, label: "Tab hidden", detail: "6 s", tone: "warning" },
  { at: "09:47", icon: ClipboardPaste, label: "Large paste", detail: "214 chars", tone: "warning" },
  { at: "15:03", icon: Camera, label: "Webcam check", detail: "1 face", tone: "success" },
] as const;

export function IntegrityVignette() {
  return (
    <div className="flex h-full flex-col justify-center gap-2 p-5">
      {EVENTS.map((e, i) => (
        <motion.div
          key={e.at}
          initial={{ opacity: 0, x: -8 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={inView}
          transition={{ duration: 0.4, ease, delay: i * 0.12 }}
          className="flex items-center gap-3 rounded-xl bg-surface px-3 py-2.5 shadow-soft ring-1 ring-line"
        >
          <span
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
              e.tone === "warning" ? "bg-warning-soft text-warning-fg" : "bg-success-soft text-success-fg",
            )}
          >
            <e.icon weight="bold" className="size-3.5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-medium text-fg">{e.label}</p>
            <p className="text-[11px] text-fg-subtle">{e.detail}</p>
          </div>
          <span className="font-mono text-[11px] text-fg-subtle tabular-nums">{e.at}</span>
        </motion.div>
      ))}
      <p className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-fg-subtle">
        <CircleCheck weight="fill" className="size-3 text-success-fg" aria-hidden />
        Timestamped against the transcript
      </p>
    </div>
  );
}
