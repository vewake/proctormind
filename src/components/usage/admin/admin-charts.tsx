"use client";
import * as React from "react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { ChartTooltipCard } from "@/components/report/chart-tooltip";
import { shortDay } from "@/lib/progress";
import type { AdminDay } from "@/server/usage/types";

/**
 * Owner dashboard charts (inside `.pm-viz`, so --viz-* come from report.css). Sessions per day is an emphasis
 * stack — completed in the accent, the rest (in progress / ended early) in a de-emphasis grey — with a 2px
 * surface gap between the segments and the rounded end on the top one. Sign-ups per day is a single series.
 * Hover shows a per-day tooltip; every chart has a table twin.
 */

/** De-emphasis grey for "not finished" (theme-aware: mixed from the ink and the surface). */
export const VIZ_REST = "color-mix(in oklab, var(--fg) 30%, var(--surface))";

const AXIS_TICK = { fill: "var(--viz-tick)", fontSize: 11 } as const;

export const SESSION_SERIES = [
  { key: "completed", label: "Completed", color: "var(--viz-1)" },
  { key: "open", label: "Not finished", color: VIZ_REST },
] as const;

interface SessionBar {
  date: string;
  completed: number;
  open: number;
  started: number;
}

const isSessionBar = (v: unknown): v is SessionBar =>
  typeof v === "object" && v !== null && "completed" in v && "open" in v && "date" in v;

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/** Stack segment: the topmost non-empty segment gets the 4px rounded end; the upper one leaves a 2px gap. */
function segment(which: "completed" | "open") {
  return function Segment(props: unknown): React.ReactElement {
    const { x, y, width, height, payload, fill } = props as {
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      payload?: unknown;
      fill?: string;
    };
    if (!isSessionBar(payload) || x == null || y == null || !width || !height || height <= 0) return <g />;
    const gap = which === "open" && payload.completed > 0 ? 2 : 0;
    const h = height - gap;
    if (h <= 0) return <g />;
    const top = which === "open" || payload.open === 0;
    return top ? (
      <path d={roundedTop(x, y, width, h, 4)} fill={fill} />
    ) : (
      <rect x={x} y={y} width={width} height={h} fill={fill} />
    );
  };
}

const CompletedSegment = segment("completed");
const OpenSegment = segment("open");

function SessionsTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  const p = active ? payload?.[0]?.payload : null;
  if (!isSessionBar(p)) return null;
  return (
    <ChartTooltipCard
      title={shortDay(p.date)}
      rows={[
        { key: "started", label: p.started === 1 ? "session started" : "sessions started", value: String(p.started) },
        ...SESSION_SERIES.map((s) => ({ key: s.key, label: s.label.toLowerCase(), value: String(p[s.key]), color: s.color })),
      ]}
    />
  );
}

function niceTop(max: number): number {
  return Math.max(4, max);
}

export function Legend({ items }: { items: readonly { key: string; label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-muted" aria-hidden>
      {items.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function TableTwin({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="group mt-1">
      <summary className="w-fit cursor-pointer text-caption text-fg-subtle underline-offset-4 hover:text-fg-muted hover:underline">
        Show as a table
      </summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-line">
        <table className="w-full text-caption">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-surface-2 text-fg-muted">
            <tr>
              {head.map((h, i) => (
                <th key={h} scope="col" className={i === 0 ? "px-3 py-1.5 text-left font-medium" : "px-3 py-1.5 text-right font-medium"}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={String(r[0])}>
                {r.map((c, i) => (
                  <td key={i} className={i === 0 ? "px-3 py-1.5 text-fg" : "px-3 py-1.5 text-right text-fg tabular-nums"}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function EmptyChart({ height, children }: { height: number; children: React.ReactNode }) {
  return (
    <div
      className="flex items-center justify-center rounded-xl border border-line bg-surface-2/50 text-small text-fg-muted"
      style={{ height }}
    >
      {children}
    </div>
  );
}

/** Sessions started per day, split into completed vs not finished. */
export function SessionsChart({ days, height = 220 }: { days: AdminDay[]; height?: number }) {
  const data: SessionBar[] = days.map((d) => ({
    date: d.date,
    completed: d.completed,
    open: Math.max(0, d.started - d.completed),
    started: d.started,
  }));
  const max = Math.max(0, ...data.map((d) => d.started));
  return (
    <figure className="flex flex-col gap-3">
      <Legend items={SESSION_SERIES} />
      {max === 0 ? (
        <EmptyChart height={height}>No sessions in this period</EmptyChart>
      ) : (
        <BarChart
          responsive
          data={data}
          margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          style={{ width: "100%", height }}
          accessibilityLayer
        >
          <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={shortDay}
            tick={AXIS_TICK}
            axisLine={{ stroke: "var(--viz-axis)" }}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={20}
            height={26}
          />
          <YAxis
            domain={[0, niceTop]}
            allowDecimals={false}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
            width={30}
          />
          <Tooltip content={<SessionsTooltip />} cursor={{ fill: "var(--viz-band)" }} />
          <Bar
            dataKey="completed"
            name="Completed"
            stackId="sessions"
            fill={SESSION_SERIES[0].color}
            shape={CompletedSegment}
            maxBarSize={24}
            animationDuration={700}
          />
          <Bar
            dataKey="open"
            name="Not finished"
            stackId="sessions"
            fill={SESSION_SERIES[1].color}
            shape={OpenSegment}
            maxBarSize={24}
            animationDuration={700}
          />
        </BarChart>
      )}
      <TableTwin
        caption="Sessions per day"
        head={["Day", "Started", "Completed", "Not finished"]}
        rows={[...data].reverse().map((d) => [shortDay(d.date), d.started, d.completed, d.open])}
      />
    </figure>
  );
}

const isSignupDay = (v: unknown): v is AdminDay => typeof v === "object" && v !== null && "signups" in v && "date" in v;

function SignupsTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  const p = active ? payload?.[0]?.payload : null;
  if (!isSignupDay(p)) return null;
  return (
    <ChartTooltipCard
      title={shortDay(p.date)}
      rows={[{ key: "s", label: p.signups === 1 ? "sign-up" : "sign-ups", value: String(p.signups), color: "var(--viz-1)" }]}
    />
  );
}

/** New accounts per day (single series: the card title names it, no legend). */
export function SignupsChart({ days, height = 220 }: { days: AdminDay[]; height?: number }) {
  const max = Math.max(0, ...days.map((d) => d.signups));
  return (
    <figure className="flex flex-col gap-3">
      {max === 0 ? (
        <EmptyChart height={height}>No sign-ups in this period</EmptyChart>
      ) : (
        <BarChart
          responsive
          data={days}
          margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          style={{ width: "100%", height }}
          accessibilityLayer
        >
          <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={shortDay}
            tick={AXIS_TICK}
            axisLine={{ stroke: "var(--viz-axis)" }}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={20}
            height={26}
          />
          <YAxis domain={[0, niceTop]} allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} width={30} />
          <Tooltip content={<SignupsTooltip />} cursor={{ fill: "var(--viz-band)" }} />
          <Bar
            dataKey="signups"
            name="Sign-ups"
            fill="var(--viz-1)"
            radius={[4, 4, 0, 0]}
            maxBarSize={24}
            animationDuration={700}
          />
        </BarChart>
      )}
      <TableTwin
        caption="Sign-ups per day"
        head={["Day", "Sign-ups"]}
        rows={[...days].reverse().map((d) => [shortDay(d.date), d.signups])}
      />
    </figure>
  );
}
