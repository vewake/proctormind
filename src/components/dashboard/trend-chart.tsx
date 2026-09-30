"use client";
import * as React from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { ChartTooltipCard } from "@/components/report/chart-tooltip";

export interface TrendPoint {
  idx: number;
  label: string;
  overall: number;
  understanding: number;
}

const SERIES = [
  { key: "overall", label: "Overall", color: "var(--viz-1)" },
  { key: "understanding", label: "Understanding", color: "var(--viz-2)" },
] as const;

function isPoint(v: unknown): v is TrendPoint {
  return typeof v === "object" && v !== null && "overall" in v && "understanding" in v;
}

function TrendTooltip({ active, payload }: Partial<TooltipContentProps<number, string>>) {
  const p = active ? payload?.[0]?.payload : null;
  if (!isPoint(p)) return null;
  return (
    <ChartTooltipCard
      title={p.label}
      rows={SERIES.map((s) => ({ key: s.key, label: s.label.toLowerCase(), value: String(p[s.key]), color: s.color }))}
    />
  );
}

/** Overall + understanding across completed sessions. Two series: legend always, end labels when they don't collide. */
export function TrendChart({ data, height = 240 }: { data: TrendPoint[]; height?: number }) {
  if (data.length === 0) return null;
  const last = data[data.length - 1];
  const labelEnds = Math.abs(last.overall - last.understanding) >= 9;
  const labelOf = new Map(data.map((d) => [d.idx, d.label]));
  return (
    <figure className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-fg-muted" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <LineChart
        responsive
        data={data}
        margin={{ top: 12, right: labelEnds ? 40 : 16, bottom: 0, left: 0 }}
        style={{ width: "100%", height }}
        accessibilityLayer
      >
        <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
        <XAxis
          dataKey="idx"
          type="category"
          tickFormatter={(v: number) => labelOf.get(v) ?? ""}
          tick={{ fill: "var(--viz-tick)", fontSize: 11 }}
          axisLine={{ stroke: "var(--viz-axis)" }}
          tickLine={false}
          interval="preserveStartEnd"
          minTickGap={24}
          padding={{ left: 8, right: 8 }}
          height={26}
        />
        <YAxis
          domain={[0, 100]}
          ticks={[0, 25, 50, 75, 100]}
          tick={{ fill: "var(--viz-tick)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={32}
        />
        <ReferenceLine
          y={80}
          stroke="var(--viz-axis)"
          strokeWidth={1}
          label={{ value: "Interview-ready", position: "insideTopLeft", fill: "var(--fg-subtle)", fontSize: 11 }}
        />
        <Tooltip content={<TrendTooltip />} cursor={{ stroke: "var(--viz-axis)", strokeWidth: 1 }} />
        {SERIES.map((s) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={s.color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            dot={{ r: 4, fill: s.color, stroke: "var(--viz-surface)", strokeWidth: 2 }}
            activeDot={{ r: 6, fill: s.color, stroke: "var(--viz-surface)", strokeWidth: 2 }}
            animationDuration={900}
          />
        ))}
        {labelEnds &&
          SERIES.map((s) => (
            <ReferenceDot
              key={`end-${s.key}`}
              x={last.idx}
              y={last[s.key]}
              r={0}
              label={{ value: String(last[s.key]), position: "right", fill: "var(--fg)", fontSize: 12, fontWeight: 600, offset: 10 }}
            />
          ))}
      </LineChart>
      <figcaption className="sr-only">
        Scores by session:{" "}
        {data.map((d) => `${d.label}: overall ${d.overall}, understanding ${d.understanding}`).join("; ")}.
      </figcaption>
    </figure>
  );
}
