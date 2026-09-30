"use client";
import * as React from "react";
import { AnimatePresence, motion, useInView } from "motion/react";
import { Check, CircleCheck, Gauge, Mic, Play } from "@/components/icons";
import { cn, formatClock } from "@/lib/utils";
import { Caret, LiveDot, Orb, Waveform } from "./orb";

/* ───────────────────────── Script ───────────────────────── */

type TokKind = "kw" | "fn" | "bi" | "cm" | "pl" | "pn";
type Tok = readonly [TokKind, string];

const TOK_CLASS: Record<TokKind, string> = {
  kw: "text-[#7c3aed] dark:text-[#c4a1ff]",
  fn: "text-accent",
  bi: "text-info-fg",
  cm: "text-fg-subtle italic",
  pl: "text-fg",
  pn: "text-fg-muted",
};

const CODE: { indent: string; toks: Tok[] }[] = [
  {
    indent: "",
    toks: [
      ["kw", "def"],
      ["pl", " "],
      ["fn", "pair_sums"],
      ["pn", "("],
      ["pl", "amounts, target"],
      ["pn", "):"],
    ],
  },
  { indent: "    ", toks: [["cm", "# one pass, O(1) lookups"]] },
  {
    indent: "    ",
    toks: [
      ["pl", "seen "],
      ["pn", "= {}"],
    ],
  },
  {
    indent: "    ",
    toks: [
      ["kw", "for"],
      ["pl", " i, x "],
      ["kw", "in"],
      ["pl", " "],
      ["bi", "enumerate"],
      ["pn", "("],
      ["pl", "amounts"],
      ["pn", "):"],
    ],
  },
  {
    indent: "        ",
    toks: [
      ["pl", "need "],
      ["pn", "= "],
      ["pl", "target "],
      ["pn", "- "],
      ["pl", "x"],
    ],
  },
  {
    indent: "        ",
    toks: [
      ["kw", "if"],
      ["pl", " need "],
      ["kw", "in"],
      ["pl", " seen"],
      ["pn", ":"],
    ],
  },
  {
    indent: "            ",
    toks: [
      ["kw", "return"],
      ["pn", " ["],
      ["pl", "seen"],
      ["pn", "["],
      ["pl", "need"],
      ["pn", "], "],
      ["pl", "i"],
      ["pn", "]"],
    ],
  },
  {
    indent: "        ",
    toks: [
      ["pl", "seen"],
      ["pn", "["],
      ["pl", "x"],
      ["pn", "] = "],
      ["pl", "i"],
    ],
  },
  {
    indent: "    ",
    toks: [
      ["kw", "return"],
      ["pn", " []"],
    ],
  },
];

const LINE_LEN = CODE.map((l) => l.toks.reduce((n, [, s]) => n + s.length, 0));
const LINE_START = LINE_LEN.map((_, i) => LINE_LEN.slice(0, i).reduce((a, b) => a + b, 0));
const TOTAL_CHARS = LINE_LEN.reduce((a, b) => a + b, 0);
/** chars typed before the candidate pauses to talk (end of `seen = {}`) */
const PHASE_A_CHARS = LINE_START[3];

type Who = "mira" | "you";
interface Turn {
  who: Who;
  start: number;
  dur: number;
  text: string;
}

// All times in ms from the start of the loop.
const T = {
  typeA: 400,
  typeACharMs: 32,
  typeB: 8800,
  typeBCharMs: 26,
  run: 11900,
  runDone: 12900,
  signals: 20600,
  loop: 25500,
  fade: 700,
};

const TURNS: Turn[] = [
  { who: "mira", start: 2800, dur: 2600, text: "Walk me through why you reached for a hash map here." },
  { who: "you", start: 5600, dur: 3000, text: "I need O(1) lookups for the complements, so one pass keeps it linear." },
  {
    who: "mira",
    start: 13700,
    dur: 3000,
    text: "You said linear — but what happens to that loop when the input has duplicates?",
  },
  {
    who: "you",
    start: 17000,
    dur: 3300,
    text: "I check before I insert, so a value can pair with an earlier copy, never with itself.",
  },
];

/** The frame shown when motion is reduced: everything complete, nobody speaking. */
const STILL_T = 22400;

function typedAt(t: number) {
  if (t < T.typeA) return 0;
  const a = Math.min(PHASE_A_CHARS, Math.floor((t - T.typeA) / T.typeACharMs));
  if (t < T.typeB) return a;
  return Math.min(TOTAL_CHARS, PHASE_A_CHARS + Math.floor((t - T.typeB) / T.typeBCharMs));
}

function speakingAt(t: number): Who | null {
  const turn = TURNS.find((x) => t >= x.start && t < x.start + x.dur);
  return turn?.who ?? null;
}

/* ───────────────────────── Clock ───────────────────────── */

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeReduce(onChange: () => void) {
  const mq = window.matchMedia(REDUCE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Hydration-safe: renders the animated (t = 0) markup on the server, then switches after hydration. */
function usePrefersReducedMotion() {
  return React.useSyncExternalStore(
    subscribeReduce,
    () => window.matchMedia(REDUCE_QUERY).matches,
    () => false,
  );
}

/** Drives the loop with rAF, quantized to 50 ms. Pauses off-screen / in background tabs. */
function useLoopClock(ref: React.RefObject<HTMLElement | null>) {
  const reduce = usePrefersReducedMotion();
  const inView = useInView(ref, { amount: 0.15 });
  const [t, setT] = React.useState(0);
  const elapsed = React.useRef(0);

  React.useEffect(() => {
    if (reduce || !inView) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(100, now - last));
      last = now;
      if (document.visibilityState === "visible") {
        elapsed.current = (elapsed.current + dt) % T.loop;
        setT(Math.floor(elapsed.current / 50) * 50);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduce, inView]);

  return reduce ? STILL_T : t;
}

/* ───────────────────────── Mock ───────────────────────── */

export function HeroMock() {
  const ref = React.useRef<HTMLDivElement>(null);
  const t = useLoopClock(ref);
  const typed = typedAt(t);
  const speaking = speakingAt(t);
  const fading = t < 150 || t > T.loop - T.fade;
  const tests: "idle" | "running" | "done" = t < T.run ? "idle" : t < T.runDone ? "running" : "done";
  const remaining = 1900 - Math.floor(t / 1000);

  return (
    <div
      ref={ref}
      role="img"
      aria-label="A ProctorMind session: a coding problem, a Python editor with passing tests, and Mira, the voice interviewer, asking the candidate to explain their use of a hash map and then challenging their complexity claim."
      className="relative"
    >
      {/* ambient glow under the window */}
      <div
        aria-hidden
        className="absolute inset-x-[8%] top-[12%] -bottom-6 -z-10 rounded-[48px] bg-brand opacity-25 blur-3xl dark:opacity-30"
      />

      <div
        aria-hidden
        className="overflow-hidden rounded-[22px] border border-line-strong bg-surface shadow-float ring-1 ring-black/[0.02] md:rounded-3xl dark:ring-white/[0.03]"
      >
        {/* window chrome */}
        <div className="flex h-11 items-center gap-3 border-b border-line bg-surface-2/60 px-4">
          <div className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-[#ff5f57]/85" />
            <span className="size-2.5 rounded-full bg-[#febc2e]/85" />
            <span className="size-2.5 rounded-full bg-[#28c840]/85" />
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2 text-[12px] text-fg-muted">
            <span className="truncate font-medium text-fg">Technical Interview</span>
            <span className="hidden text-fg-subtle sm:inline">·</span>
            <span className="hidden sm:inline">Question 2 of 3</span>
          </div>
          <div className="flex items-center gap-2 text-[11.5px]">
            <span className="hidden items-center gap-1.5 rounded-full bg-success-soft px-2 py-0.5 font-medium text-success-fg sm:inline-flex">
              <LiveDot />
              Live
            </span>
            <span className="font-mono text-fg-muted tabular-nums">{formatClock(remaining)}</span>
          </div>
        </div>

        <div className="grid md:grid-cols-[minmax(0,1fr)_280px] lg:grid-cols-[250px_minmax(0,1fr)_300px]">
          <ProblemPane />
          <div className="flex min-w-0 flex-col border-line md:border-r">
            <EditorPane typed={typed} fading={fading} />
            <TestStrip state={tests} fading={fading} />
          </div>
          <InterviewerRail t={t} speaking={speaking} fading={fading} />
        </div>
      </div>
    </div>
  );
}

function ProblemPane() {
  return (
    <div className="hidden flex-col gap-4 border-r border-line p-5 text-[12.5px] leading-relaxed lg:flex">
      <div className="flex items-center gap-1.5">
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">Coding</span>
        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-fg">Medium</span>
      </div>
      <p className="text-[15px] font-semibold tracking-[-0.02em] text-fg">Matching order totals</p>
      <p className="text-fg-muted">
        Your order service logs each basket total in sequence. Given <Code>amounts</Code> and a <Code>target</Code>,
        return the indices of the two orders whose totals add up to <Code>target</Code>.
      </p>
      <div className="rounded-xl border border-line bg-surface-2/70 p-3 font-mono text-[11.5px] leading-[1.7] text-fg-muted">
        <div>
          <span className="text-fg-subtle">amounts</span> = [40, 15, 25, 60]
        </div>
        <div>
          <span className="text-fg-subtle">target</span>&nbsp; = 85
        </div>
        <div className="text-fg">→ [2, 3]</div>
      </div>
      <ul className="space-y-1 text-[11.5px] text-fg-subtle">
        <li>2 ≤ n ≤ 10⁵</li>
        <li>Exactly one valid pair exists</li>
      </ul>
      <div className="mt-auto flex flex-wrap gap-1.5">
        {["hashing", "arrays"].map((x) => (
          <span key={x} className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[10.5px] text-fg-subtle">
            {x}
          </span>
        ))}
      </div>
    </div>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded-md border border-line bg-surface-2 px-1 py-px font-mono text-[11px] text-fg">
      {children}
    </code>
  );
}

function EditorPane({ typed, fading }: { typed: number; fading: boolean }) {
  const lines: React.ReactNode[] = [];
  for (let i = 0; i < CODE.length; i++) {
    const start = LINE_START[i];
    // a line appears (indent + caret) as soon as the previous one is finished — like pressing Enter
    if (typed < start) break;
    const shown = Math.min(LINE_LEN[i], typed - start);
    const caretHere = i === CODE.length - 1 || typed < LINE_START[i + 1];
    let left = shown;
    const parts: React.ReactNode[] = [];
    for (let k = 0; k < CODE[i].toks.length && left > 0; k++) {
      const [kind, text] = CODE[i].toks[k];
      const slice = text.slice(0, left);
      left -= slice.length;
      parts.push(
        <span key={k} className={TOK_CLASS[kind]}>
          {slice}
        </span>,
      );
    }
    lines.push(
      <div key={i} className="flex">
        <span className="w-8 shrink-0 pr-3 text-right text-fg-subtle/70 select-none">{i + 1}</span>
        <span className="whitespace-pre">
          {CODE[i].indent}
          {parts}
          {caretHere && <Caret />}
        </span>
      </div>,
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-[var(--editor-bg)]">
      <div className="flex h-10 items-center justify-between border-b border-line px-3">
        <div className="flex items-center gap-1">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-2.5 py-1 font-mono text-[11.5px] text-fg shadow-soft ring-1 ring-line">
            <span className="size-1.5 rounded-full bg-accent" />
            solution.py
          </span>
          <span className="hidden rounded-lg px-2.5 py-1 font-mono text-[11.5px] text-fg-subtle sm:inline">
            tests.txt
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="hidden rounded-full border border-line px-2 py-0.5 text-[11px] text-fg-muted sm:inline">
            Python 3
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-fg px-2.5 py-1 text-[11px] font-medium text-canvas">
            <Play weight="fill" className="size-2.5" />
            Run
          </span>
        </div>
      </div>
      <div
        className={cn(
          "min-h-[228px] overflow-hidden px-2 py-3 font-mono text-[11.5px] leading-[1.75] transition-opacity duration-500 sm:text-[12.5px]",
          fading ? "opacity-0" : "opacity-100",
        )}
      >
        {lines}
      </div>
    </div>
  );
}

function TestStrip({ state, fading }: { state: "idle" | "running" | "done"; fading: boolean }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line bg-surface px-4 py-2.5 text-[11.5px]">
      <span className="font-medium text-fg">Tests</span>
      <div className={cn("flex flex-wrap items-center gap-1.5 transition-opacity duration-500", fading && "opacity-0")}>
        <AnimatePresence mode="wait" initial={false}>
          {state === "idle" && (
            <motion.span
              key="idle"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="text-fg-subtle"
            >
              Not run yet
            </motion.span>
          )}
          {state === "running" && (
            <motion.span
              key="running"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="inline-flex items-center gap-2 text-fg-muted"
            >
              <span className="size-3 animate-spin rounded-full border-[1.5px] border-accent/25 border-t-accent" />
              Running tests…
            </motion.span>
          )}
          {state === "done" && (
            <motion.span
              key="done"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex flex-wrap items-center gap-1.5"
            >
              <Pill tone="success" className="max-sm:hidden">
                <Check weight="bold" className="size-3" />
                Samples 3/3
              </Pill>
              <Pill tone="success">
                <Check weight="bold" className="size-3" />
                Hidden 12/12
              </Pill>
              <Pill tone="accent">
                <Gauge weight="bold" className="size-3" />
                O(n) measured
              </Pill>
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <span className="ml-auto hidden font-mono text-[11px] text-fg-subtle xl:inline">
        {state === "done" ? "41 ms" : ""}
      </span>
    </div>
  );
}

function Pill({
  tone,
  className,
  children,
}: {
  tone: "success" | "accent";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium",
        tone === "success" ? "bg-success-soft text-success-fg" : "bg-accent-soft text-accent",
        className,
      )}
    >
      {children}
    </span>
  );
}

function InterviewerRail({ t, speaking, fading }: { t: number; speaking: Who | null; fading: boolean }) {
  const visible = TURNS.filter((x) => t >= x.start);
  const showSignals = t >= T.signals;
  const miraSpeaking = speaking === "mira";
  const youSpeaking = speaking === "you";

  return (
    <div className="flex flex-col border-t border-line bg-surface md:border-t-0">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
        <Orb size={36} active={miraSpeaking} />
        <div className="min-w-0">
          <p className="text-[13px] font-semibold tracking-[-0.01em] text-fg">Mira</p>
          <p className="flex items-center gap-1.5 text-[11.5px] text-fg-muted">
            <span className={cn("size-1.5 rounded-full", miraSpeaking ? "bg-accent" : "bg-success")} />
            {miraSpeaking ? "Speaking" : youSpeaking ? "Listening" : "Following along"}
          </p>
        </div>
        <span className="ml-auto rounded-full border border-line px-2 py-0.5 text-[10.5px] text-fg-subtle">
          Interviewer
        </span>
      </div>

      {/* captions are absolutely positioned so new turns never change the mock's height */}
      <div className="relative min-h-[210px] flex-1 md:min-h-[230px]">
        <div
          className={cn(
            "absolute inset-0 flex flex-col justify-end gap-2.5 overflow-hidden px-4 py-4 transition-opacity duration-500 [mask-image:linear-gradient(to_bottom,transparent,black_16%)]",
            fading && "opacity-0",
          )}
        >
          <AnimatePresence initial={false}>
            {visible.map((turn) => (
              <Caption key={turn.start} turn={turn} t={t} dim={visible[visible.length - 1] !== turn} />
            ))}
            {showSignals && (
              <motion.div
                key="signals"
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-wrap gap-1.5 pt-1"
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success-fg">
                  <CircleCheck weight="fill" className="size-3" />
                  Explanation matches code
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                  <Gauge weight="bold" className="size-3" />
                  Claim verified: O(n)
                </span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="flex items-center gap-3 border-t border-line px-4 py-3">
        <span
          className={cn(
            "inline-flex size-8 items-center justify-center rounded-full transition-colors",
            youSpeaking ? "bg-accent text-accent-fg" : "bg-surface-2 text-fg-muted",
          )}
        >
          <Mic weight={youSpeaking ? "fill" : "regular"} className="size-3.5" />
        </span>
        <Waveform
          bars={22}
          active={youSpeaking}
          className={cn(
            "h-5 flex-1 justify-between transition-colors",
            youSpeaking ? "text-accent" : "text-fg-subtle/60",
          )}
          barClassName="w-[2.5px]"
        />
        <span className="w-16 text-right text-[11px] text-fg-subtle">{youSpeaking ? "You" : "Mic on"}</span>
      </div>
    </div>
  );
}

function Caption({ turn, t, dim }: { turn: Turn; t: number; dim: boolean }) {
  const words = turn.text.split(" ");
  const progress = Math.min(1, (t - turn.start) / (turn.dur * 0.82));
  const shown = Math.max(1, Math.ceil(progress * words.length));
  const mira = turn.who === "mira";

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: dim ? 0.82 : 1, y: 0, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ type: "spring", stiffness: 260, damping: 28 }}
      className={cn("flex flex-col gap-1", mira ? "items-start" : "items-end")}
    >
      <span className="px-1 text-[10.5px] font-medium tracking-wide text-fg-muted uppercase">
        {mira ? "Mira" : "You"}
      </span>
      <p
        className={cn(
          "max-w-[92%] rounded-2xl px-3 py-2 text-[12.5px] leading-snug",
          mira ? "rounded-tl-md bg-surface-2 text-fg ring-1 ring-line" : "rounded-tr-md bg-accent-solid text-white",
        )}
      >
        {words.slice(0, shown).join(" ")}
        {shown < words.length && <span className="opacity-0">{" " + words.slice(shown).join(" ")}</span>}
      </p>
    </motion.div>
  );
}
