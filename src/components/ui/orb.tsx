"use client";
/**
 * Orb — the interviewer's glossy sphere, drawn with plain DOM layers (gradients, no WebGL) so it renders the
 * same on every GPU, scales with its box and never needs a resize pass. It matches the marketing / auth orb
 * (components/marketing/orb.tsx): a blurple sphere with a slowly turning blurple → violet → orange → pink
 * swirl, a soft top-left highlight and a halo.
 *
 * Audio levels are pulled every animation frame through getters and written straight into CSS custom
 * properties (--pm-orb-level / --pm-orb-ring / --pm-orb-turn) — React never re-renders on the audio path.
 * The loop pauses while the orb is off-screen or hidden, and honours prefers-reduced-motion.
 */
import * as React from "react";
import { cn } from "@/lib/utils";

/** What the orb is doing: listening = candidate's mic level drives a ring; talking = output level drives the sphere. */
export type OrbMode = "idle" | "listening" | "talking" | "thinking" | "muted";

export interface OrbProps {
  mode?: OrbMode;
  /** 0..1 microphone level (read every frame) */
  getInputVolume?: () => number;
  /** 0..1 interviewer output level (read every frame) */
  getOutputVolume?: () => number;
  /** candidate is mid-turn: a little more lift while listening */
  emphasis?: boolean;
  /** starting angle of the swirl, so two orbs on a page don't turn in lockstep */
  seed?: number;
  className?: string;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** degrees per second the swirl turns, per mode */
const SPIN: Record<OrbMode, number> = { idle: 10, listening: 14, talking: 22, thinking: 46, muted: 4 };

export function Orb({ mode = "idle", getInputVolume, getOutputVolume, emphasis = false, seed = 7, className }: OrbProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const live = React.useRef({ mode, getInputVolume, getOutputVolume, emphasis });
  React.useLayoutEffect(() => {
    live.current = { mode, getInputVolume, getOutputVolume, emphasis };
  });

  React.useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let visible = true;
    let last = performance.now();
    let turn = (seed * 47) % 360;
    let spin = SPIN[live.current.mode];
    let level = 0.12;
    let ring = 0;

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { mode: m, getInputVolume: gin, getOutputVolume: gout, emphasis: emph } = live.current;
      const t = now / 1000;
      const input = clamp01(gin?.() ?? 0);
      const output = clamp01(gout?.() ?? 0);

      let targetLevel = 0.12 + 0.04 * Math.sin(t * 0.9);
      let targetRing = 0;
      let targetSpin = SPIN[m];
      if (m === "talking") {
        // no measurable level (e.g. browser speech): a natural speech-like pulse so it never looks frozen
        const out = output > 0.02 ? output : 0.45 + 0.25 * Math.sin(t * 3.6) * Math.sin(t * 1.3 + 0.4) + 0.08 * Math.sin(t * 7.1);
        targetLevel = 0.3 + clamp01(out) * 0.7;
        targetSpin += clamp01(out) * 40;
      } else if (m === "listening") {
        targetLevel = 0.14 + input * 0.45 + (emph ? 0.06 : 0);
        targetRing = clamp01(input * 1.6 + (emph ? 0.2 : 0));
        targetSpin += input * 30;
      } else if (m === "thinking") {
        targetLevel = 0.2 + 0.08 * Math.sin(t * 2.4);
      } else if (m === "muted") {
        targetLevel = 0.04;
      }
      if (reduce.matches) {
        targetSpin = 0;
        targetLevel *= 0.35;
      }

      // quick attack, slow release — reads as breathing rather than jitter
      level += (targetLevel - level) * (targetLevel > level ? 0.3 : 0.07);
      ring += (targetRing - ring) * (targetRing > ring ? 0.35 : 0.08);
      spin += (targetSpin - spin) * 0.05;
      turn = (turn + spin * dt) % 360;

      el.style.setProperty("--pm-orb-level", level.toFixed(3));
      el.style.setProperty("--pm-orb-ring", ring.toFixed(3));
      el.style.setProperty("--pm-orb-turn", `${turn.toFixed(2)}deg`);
      if (visible) raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      if (visible) start();
    });
    io.observe(el);
    start();
    return () => {
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [seed]);

  const dim = mode === "muted";
  return (
    <div
      ref={rootRef}
      aria-hidden
      className={cn("relative aspect-square [container-type:inline-size]", className)}
      style={
        {
          "--pm-orb-level": 0.12,
          "--pm-orb-ring": 0,
          "--pm-orb-turn": `${(seed * 47) % 360}deg`,
        } as React.CSSProperties
      }
    >
      {/* halo */}
      <span
        className="pointer-events-none absolute -inset-[16%] rounded-full transition-[filter] duration-700"
        style={{
          background:
            "radial-gradient(closest-side, rgb(168 85 247 / 0.42), rgb(99 91 255 / 0.2) 58%, transparent 100%)",
          opacity: "calc(0.42 + var(--pm-orb-level) * 0.58)",
          transform: "scale(calc(0.9 + var(--pm-orb-level) * 0.22))",
          filter: dim ? "saturate(0.2)" : undefined,
        }}
      />
      {/* listening ring */}
      <span
        className="pointer-events-none absolute -inset-[5%] rounded-full"
        style={{
          boxShadow: "0 0 0 1.2cqw rgb(124 117 255 / 0.55), 0 0 6cqw 1cqw rgb(124 117 255 / 0.3)",
          opacity: "calc(var(--pm-orb-ring) * 0.85)",
          transform: "scale(calc(0.97 + var(--pm-orb-ring) * 0.1))",
        }}
      />
      {/* sphere */}
      <span
        className={cn(
          "absolute inset-0 overflow-hidden rounded-full transition-[filter,opacity] duration-700 [clip-path:circle(50%)]",
          dim && "opacity-80",
        )}
        style={{
          background: "#635bff",
          transform: "scale(calc(0.97 + var(--pm-orb-level) * 0.07))",
          boxShadow: "0 5cqw 16cqw -6cqw rgb(99 91 255 / 0.55)",
          filter: dim ? "saturate(0.3) brightness(0.95)" : undefined,
        }}
      >
        {/* swirl */}
        <span
          className="absolute -inset-[30%] will-change-transform"
          style={{
            background: "conic-gradient(from 0deg, #635bff, #a855f7, #f6821f, #ec4899, #a855f7, #635bff)",
            filter: "blur(14cqw) saturate(1.15)",
            transform: "rotate(var(--pm-orb-turn))",
          }}
        />
        {/* a second, counter-turning wash keeps the colours moving like a liquid instead of a wheel */}
        <span
          className="absolute -inset-[10%] will-change-transform"
          style={{
            background:
              "radial-gradient(45% 40% at 30% 72%, rgb(236 72 153 / 0.45), transparent 70%), radial-gradient(40% 36% at 72% 30%, rgb(99 91 255 / 0.55), transparent 72%)",
            filter: "blur(4cqw)",
            transform: "rotate(calc(var(--pm-orb-turn) * -0.6))",
          }}
        />
        {/* volume: depth shading at the bottom, a highlight at the top left, a soft inner rim */}
        <span
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 50% 118%, rgb(24 12 80 / 0.5), transparent 58%), radial-gradient(circle at 32% 26%, rgb(255 255 255 / 0.85), rgb(255 255 255 / 0) 36%), radial-gradient(circle at 70% 82%, rgb(255 255 255 / 0.16), rgb(255 255 255 / 0) 42%)",
            boxShadow: "inset 0 -4cqw 10cqw rgb(20 10 60 / 0.3), inset 0 1.5cqw 4cqw rgb(255 255 255 / 0.3)",
          }}
        />
      </span>
    </div>
  );
}
