"use client";
import * as React from "react";
import { motion } from "motion/react";
import { ChatCircleDots, Check, CircleAlert, CircleCheck } from "@/components/icons";
import { cn } from "@/lib/utils";
import { MicroLabel, Panel } from "./kit";
import { ease, inView, useCalmTransition } from "./motion-kit";

/*
 * One mini visual per Lab format. Each sits in a Well that is also a size container (`@container`), so the
 * same visual adapts to a phone carousel card (~280 px), a bento cell (~340 px) or the wide tile (~700 px).
 */

/* ───────────────────────── System design: whiteboard ───────────────────────── */

function Node({
  children,
  accent = false,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  accent?: boolean;
  className?: string;
  delay?: number;
}) {
  const calm = useCalmTransition();
  return (
    <motion.span
      initial={{ opacity: 0, scale: 0.94 }}
      whileInView={{ opacity: 1, scale: 1 }}
      viewport={inView}
      transition={calm({ duration: 0.35, ease, delay })}
      className={cn(
        "justify-self-center rounded-lg border bg-surface px-2 py-1 text-micro font-medium whitespace-nowrap shadow-soft @md:px-2.5 @md:py-1.5",
        accent ? "border-accent/50 text-fg ring-2 ring-accent/15" : "border-line-strong text-fg-muted",
        className,
      )}
    >
      {children}
    </motion.span>
  );
}

/** Horizontal connector with an arrowhead, drawn left to right. */
function HArrow({ delay = 0 }: { delay?: number }) {
  const calm = useCalmTransition();
  return (
    <motion.span
      initial={{ scaleX: 0 }}
      whileInView={{ scaleX: 1 }}
      viewport={inView}
      transition={calm({ duration: 0.4, ease, delay })}
      className="relative mx-0.5 h-px origin-left bg-fg-subtle/60 after:absolute after:top-1/2 after:right-0 after:-translate-y-1/2 after:border-y-[3px] after:border-l-[5px] after:border-y-transparent after:border-l-fg-subtle/60 after:content-['']"
    />
  );
}

/** Vertical connector (down) under a node. */
function VArrow({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative my-1 h-4 w-px justify-self-center bg-fg-subtle/60 after:absolute after:bottom-0 after:left-1/2 after:-translate-x-1/2 after:border-x-[3px] after:border-t-[5px] after:border-x-transparent after:border-t-fg-subtle/60 after:content-['']",
        className,
      )}
    />
  );
}

export function WhiteboardVisual() {
  return (
    <div className="flex h-full items-center justify-center gap-8 p-3 @sm:p-4 @xl:px-8">
      <div className="grid w-full max-w-[26rem] grid-cols-[auto_minmax(10px,1fr)_auto_minmax(10px,1fr)_auto_minmax(10px,1fr)_auto] items-center">
        <Node>Client</Node>
        <HArrow delay={0.15} />
        <Node delay={0.1}>API</Node>
        <HArrow delay={0.3} />
        <Node accent delay={0.2}>
          Queue
        </Node>
        <HArrow delay={0.45} />
        <Node delay={0.3}>Worker</Node>

        <VArrow className="col-start-3 row-start-2" />
        <VArrow className="col-start-7 row-start-2" />

        <Node className="col-start-3 row-start-3" delay={0.4}>
          Cache
        </Node>
        <span className="col-start-5 row-start-3 hidden -rotate-2 justify-self-center rounded-md bg-warning-soft px-2 py-1 text-micro font-medium whitespace-nowrap text-warning-fg shadow-soft @sm:block">
          9 am spike
        </span>
        <Node className="col-start-7 row-start-3" delay={0.5}>
          Database
        </Node>
      </div>

      <Panel className="hidden w-56 shrink-0 p-3.5 @xl:block">
        <MicroLabel>Feedback · Scale</MicroLabel>
        <p className="mt-2 flex items-start gap-2 text-caption text-fg">
          <CircleCheck weight="fill" className="mt-0.5 size-3.5 shrink-0 text-success-fg" />
          The queue soaks up the 9 am spike.
        </p>
        <p className="mt-1.5 flex items-start gap-2 text-caption text-fg">
          <CircleAlert weight="fill" className="mt-0.5 size-3.5 shrink-0 text-warning-fg" />
          What happens if a worker dies mid-job?
        </p>
      </Panel>
    </div>
  );
}

/* ───────────────────────── SQL: query + result grid ───────────────────────── */

const ROWS = [
  ["North", "412"],
  ["West", "389"],
  ["South", "356"],
] as const;

function Kw({ children }: { children: React.ReactNode }) {
  return <span className="text-accent">{children}</span>;
}

export function SqlVisual() {
  const calm = useCalmTransition();
  return (
    <div className="flex h-full flex-col justify-center gap-2 p-3 @sm:p-4">
      <Panel className="rounded-xl px-3 py-1.5 font-mono text-micro leading-5 text-fg">
        <p className="truncate">
          <Kw>SELECT</Kw> region, <Kw>COUNT</Kw>(*) <Kw>AS</Kw> orders
        </p>
        <p className="truncate">
          <Kw>FROM</Kw> orders <Kw>GROUP BY</Kw> region
        </p>
      </Panel>
      <Panel className="overflow-hidden rounded-xl font-mono text-micro">
        <div className="grid grid-cols-[1fr_auto] border-b border-line bg-surface-2 px-3 py-px leading-5 text-fg-subtle">
          <span>region</span>
          <span>orders</span>
        </div>
        {ROWS.map(([region, n], i) => (
          <motion.div
            key={region}
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={inView}
            transition={calm({ duration: 0.3, delay: 0.25 + i * 0.1 })}
            className="grid grid-cols-[1fr_auto] border-b border-line px-3 py-px leading-5 text-fg last:border-0"
          >
            <span>{region}</span>
            <span className="tabular-nums">{n}</span>
          </motion.div>
        ))}
      </Panel>
      <p className="inline-flex items-center gap-1.5 text-micro font-medium text-success-fg">
        <CircleCheck weight="fill" className="size-3.5" />
        Matches the expected result
      </p>
    </div>
  );
}

/* ───────────────────────── Debugging & code review: diff ───────────────────────── */

const DIFF: { n: number; sign: " " | "-" | "+"; code: string }[] = [
  { n: 7, sign: " ", code: "const n = items.length;" },
  { n: 8, sign: "-", code: "for (let i = 0; i <= n; i++) {" },
  { n: 8, sign: "+", code: "for (let i = 0; i < n; i++) {" },
  { n: 9, sign: " ", code: "  total += items[i].price;" },
];

export function DiffVisual() {
  const calm = useCalmTransition();
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Panel className="w-full max-w-[22rem] overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
          <span className="font-mono text-micro text-fg">cart.js</span>
          <span className="text-micro text-fg-subtle">1 comment</span>
        </div>
        <div className="py-1 font-mono text-micro leading-5">
          {DIFF.map((l, i) => (
            <div
              key={i}
              className={cn(
                "flex whitespace-pre",
                l.sign === "-" && "bg-danger-soft text-danger-fg",
                l.sign === "+" && "bg-success-soft text-success-fg",
                l.sign === " " && "text-fg-muted",
              )}
            >
              <span className="w-7 shrink-0 pr-2 text-right text-fg-subtle/80 select-none">{l.n}</span>
              <span className="w-3 shrink-0 select-none">{l.sign === " " ? "" : l.sign}</span>
              <span className="truncate">{l.code}</span>
            </div>
          ))}
        </div>
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={inView}
          transition={calm({ duration: 0.4, ease, delay: 0.35 })}
          className="flex items-start gap-2 border-t border-line bg-surface-2/60 px-3 py-2 text-caption text-fg"
        >
          <ChatCircleDots weight="fill" className="mt-0.5 size-3.5 shrink-0 text-accent" />
          Off by one: the last pass reads past the end.
        </motion.div>
      </Panel>
    </div>
  );
}

/* ───────────────────────── Frontend build: live preview ───────────────────────── */

export function PreviewVisual() {
  const calm = useCalmTransition();
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Panel className="w-full max-w-[22rem] overflow-hidden rounded-xl">
        <div className="flex items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-1.5">
          <span className="flex gap-1">
            <span className="size-1.5 rounded-full bg-fg-subtle/40" />
            <span className="size-1.5 rounded-full bg-fg-subtle/40" />
            <span className="size-1.5 rounded-full bg-fg-subtle/40" />
          </span>
          <span className="flex-1 truncate rounded-md bg-surface px-2 py-px text-center text-micro text-fg-subtle ring-1 ring-line">
            preview
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-1.5 py-px text-micro font-medium text-success-fg">
            <Check weight="bold" className="size-2.5" />
            4/4
          </span>
        </div>
        <div className="p-3">
          <div className="relative grid grid-cols-3 border-b border-line text-center text-micro font-medium">
            <span className="pb-1.5 text-fg-muted">Overview</span>
            <span className="pb-1.5 text-fg">Specs</span>
            <span className="pb-1.5 text-fg-muted">Reviews</span>
            <motion.span
              className="absolute -bottom-px left-0 h-0.5 w-1/3 rounded-full bg-accent"
              initial={{ x: "0%" }}
              whileInView={{ x: "100%" }}
              viewport={inView}
              transition={calm({ duration: 0.5, ease, delay: 0.4 })}
            />
          </div>
          <div className="mt-3 space-y-1.5">
            {[0.92, 0.7, 0.8].map((w, i) => (
              <motion.span
                key={i}
                className="block h-1.5 rounded-full bg-surface-3"
                style={{ width: `${w * 100}%` }}
                initial={{ opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={inView}
                transition={calm({ duration: 0.3, delay: 0.7 + i * 0.08 })}
              />
            ))}
          </div>
          <span className="mt-3 inline-flex rounded-md bg-fg px-2 py-1 text-micro font-medium text-canvas">Add to cart</span>
        </div>
      </Panel>
    </div>
  );
}

/* ───────────────────────── ML notebook: cells + output ───────────────────────── */

const BARS = [0.35, 0.62, 0.88, 0.54, 0.4, 0.22];

export function NotebookVisual() {
  const calm = useCalmTransition();
  return (
    <div className="flex h-full items-center justify-center p-4">
      <Panel className="w-full max-w-[22rem] overflow-hidden rounded-xl font-mono text-micro leading-5">
        <Cell n={2} done>
          df = load(&quot;orders.csv&quot;)
        </Cell>
        <Cell n={3} done active>
          model.fit(X_train, y_train)
        </Cell>
        <div className="flex gap-2 px-3 pt-1.5 pb-2.5">
          <span className="w-6 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex h-10 items-end gap-1">
              {BARS.map((h, i) => (
                <motion.span
                  key={i}
                  className="flex-1 origin-bottom rounded-t-sm bg-accent/70"
                  style={{ height: `${h * 100}%` }}
                  initial={{ scaleY: 0 }}
                  whileInView={{ scaleY: 1 }}
                  viewport={inView}
                  transition={calm({ duration: 0.45, ease, delay: 0.3 + i * 0.06 })}
                />
              ))}
            </div>
            <p className="mt-1.5 flex gap-3 text-fg-muted">
              <span>
                accuracy <span className="text-fg tabular-nums">0.91</span>
              </span>
              <span>
                f1 <span className="text-fg tabular-nums">0.88</span>
              </span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 border-t border-line bg-surface-2/60 px-3 py-1.5 font-sans text-fg-subtle">
          <CircleCheck weight="fill" className="size-3 text-success-fg" />
          Step 3 of 5 checked
        </div>
      </Panel>
    </div>
  );
}

function Cell({
  n,
  done,
  active = false,
  children,
}: {
  n: number;
  done: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex items-center gap-2 border-b border-line px-3 py-1", active && "bg-accent-soft/60")}>
      <span className="w-6 shrink-0 text-fg-subtle">[{n}]</span>
      <span className="min-w-0 flex-1 truncate text-fg">{children}</span>
      {done && <Check weight="bold" className="size-3 shrink-0 text-success-fg" />}
    </div>
  );
}
