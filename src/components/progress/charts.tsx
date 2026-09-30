"use client";
import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { ChartTooltipCard } from "@/components/report/chart-tooltip";
import { LEVEL_TICKS, levelName, shortDay } from "@/lib/progress";
import type { InterviewMode, Readiness } from "@/lib/types";

/**
 * Progress charts. Single series each (no legend box — the card title names it), accent line/bars on
 * recessive hairline grids, a crosshair + tooltip on hover, and an sr-only table twin under every chart.
 */

const MODE_LABEL: Record<InterviewMode, string> = {
  oa: "Online assessment",
  technical: "Technical interview",
  resume: "Resume deep-dive",
  behavioral: "Behavioral interview",
  practice: "Practice",
};

const AXIS_TICK = { fill: "var(--viz-tick)", fontSize: 11 } as const;

function payloadOf<T>(p: Partial<TooltipContentProps<number, string>>, guard: (v: unknown) => v is T): T | null {
  const v = p.active ? p.payload?.[0]?.payload : null;
  return guard(v) ? v : null;
}

// ───────────────────────────── skill level ─────────────────────────────

export interface SkillChartPoint {
  idx: number;
  day: string;
  level: number;
  mode: InterviewMode;
  questions: number;
}

const isSkill = (v: unknown): v is SkillChartPoint => typeof v === "object" && v !== null && "level" in v && "questions" in v;

function SkillTooltip(props: Partial<TooltipContentProps<number, string>>) {
  const p = payloadOf(props, isSkill);
  if (!p) return null;
  return (
    <ChartTooltipCard
      title={`${shortDay(p.day)} · ${MODE_LABEL[p.mode]}`}
      rows={[
        { key: "level", label: "level", value: levelName(p.level), color: "var(--viz-1)" },
        { key: "q", label: p.questions === 1 ? "question" : "questions", value: String(p.questions) },
      ]}
    />
  );
}

/** Question level handled about half the time, per session, against the interview-ready range. */
export function SkillChart({
  points,
  band,
  height = 220,
}: {
  points: SkillChartPoint[];
  band: { low: number; high: number };
  height?: number;
}) {
  const last = points[points.length - 1];
  const labelOf = new Map(points.map((p) => [p.idx, shortDay(p.day)]));
  return (
    <figure className="flex flex-col gap-2">
      <LineChart
        responsive
        data={points}
        margin={{ top: 10, right: 16, bottom: 0, left: 0 }}
        style={{ width: "100%", height }}
        accessibilityLayer
      >
        <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
        <ReferenceArea y1={band.low} y2={band.high} fill="var(--viz-band)" fillOpacity={1} stroke="none" ifOverflow="extendDomain" />
        <XAxis
          dataKey="idx"
          type="category"
          tickFormatter={(v: number) => labelOf.get(v) ?? ""}
          tick={AXIS_TICK}
          axisLine={{ stroke: "var(--viz-axis)" }}
          tickLine={false}
          interval="preserveStartEnd"
          minTickGap={24}
          padding={{ left: 12, right: 12 }}
          height={26}
        />
        <YAxis
          domain={[1, 5]}
          ticks={LEVEL_TICKS.map((t) => t.value)}
          tickFormatter={(v: number) => LEVEL_TICKS.find((t) => t.value === v)?.name ?? ""}
          tick={AXIS_TICK}
          axisLine={false}
          tickLine={false}
          width={62}
        />
        <Tooltip content={<SkillTooltip />} cursor={{ stroke: "var(--viz-axis)", strokeWidth: 1 }} />
        <Line
          type="monotone"
          dataKey="level"
          name="Level"
          stroke="var(--viz-1)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          dot={{ r: 4, fill: "var(--viz-1)", stroke: "var(--viz-surface)", strokeWidth: 2 }}
          activeDot={{ r: 6, fill: "var(--viz-1)", stroke: "var(--viz-surface)", strokeWidth: 2 }}
          animationDuration={800}
        />
      </LineChart>
      <figcaption className="sr-only">
        Level by session: {points.map((p) => `${shortDay(p.day)}: ${levelName(p.level)}`).join("; ")}.
        {last ? ` Latest: ${levelName(last.level)}.` : ""}
      </figcaption>
    </figure>
  );
}

// ───────────────────────────── readiness ─────────────────────────────

export interface ReadinessChartPoint {
  idx: number;
  day: string;
  overall: number;
  readiness: Readiness;
  mode: InterviewMode;
}

const READINESS_LABEL: Record<Readiness, string> = {
  ready: "Interview-ready",
  almost: "Almost there",
  developing: "Developing",
  not_yet: "Not yet",
};

/** Band names sit on the axis at each band's middle; hairlines mark the band edges. */
const BAND_TICKS = [
  { value: 22.5, name: "Not yet" },
  { value: 55, name: "Developing" },
  { value: 72.5, name: "Almost" },
  { value: 90, name: "Ready" },
];

const isReadiness = (v: unknown): v is ReadinessChartPoint =>
  typeof v === "object" && v !== null && "overall" in v && "readiness" in v;

function ReadinessTooltip(props: Partial<TooltipContentProps<number, string>>) {
  const p = payloadOf(props, isReadiness);
  if (!p) return null;
  return (
    <ChartTooltipCard
      title={`${shortDay(p.day)} · ${MODE_LABEL[p.mode]}`}
      rows={[
        { key: "overall", label: "overall", value: `${p.overall}/100`, color: "var(--viz-1)" },
        { key: "band", label: "", value: READINESS_LABEL[p.readiness] },
      ]}
    />
  );
}

/** Overall score per reported session, read against the four readiness bands. */
export function ReadinessChart({ points, height = 220 }: { points: ReadinessChartPoint[]; height?: number }) {
  const last = points[points.length - 1];
  const labelOf = new Map(points.map((p) => [p.idx, shortDay(p.day)]));
  return (
    <figure className="flex flex-col gap-2">
      <LineChart
        responsive
        data={points}
        margin={{ top: 10, right: last ? 34 : 16, bottom: 0, left: 0 }}
        style={{ width: "100%", height }}
        accessibilityLayer
      >
        <ReferenceArea y1={80} y2={100} fill="var(--viz-band)" fillOpacity={1} stroke="none" />
        {[45, 65, 80].map((y) => (
          <ReferenceLine key={y} y={y} stroke="var(--viz-grid)" strokeWidth={1} />
        ))}
        <XAxis
          dataKey="idx"
          type="category"
          tickFormatter={(v: number) => labelOf.get(v) ?? ""}
          tick={AXIS_TICK}
          axisLine={{ stroke: "var(--viz-axis)" }}
          tickLine={false}
          interval="preserveStartEnd"
          minTickGap={24}
          padding={{ left: 12, right: 12 }}
          height={26}
        />
        <YAxis
          domain={[0, 100]}
          ticks={BAND_TICKS.map((t) => t.value)}
          tickFormatter={(v: number) => BAND_TICKS.find((t) => t.value === v)?.name ?? ""}
          tick={AXIS_TICK}
          axisLine={false}
          tickLine={false}
          width={74}
        />
        <Tooltip content={<ReadinessTooltip />} cursor={{ stroke: "var(--viz-axis)", strokeWidth: 1 }} />
        <Line
          type="monotone"
          dataKey="overall"
          name="Overall"
          stroke="var(--viz-1)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          dot={{ r: 4, fill: "var(--viz-1)", stroke: "var(--viz-surface)", strokeWidth: 2 }}
          activeDot={{ r: 6, fill: "var(--viz-1)", stroke: "var(--viz-surface)", strokeWidth: 2 }}
          animationDuration={800}
        >
          <LabelList
            dataKey="overall"
            content={(props) => {
              const { x, y, index, value } = props as { x?: number; y?: number; index?: number; value?: number };
              if (index !== points.length - 1 || x == null || y == null) return null;
              return (
                <text x={Number(x) + 10} y={Number(y)} dy={4} fill="var(--fg)" fontSize={12} fontWeight={600}>
                  {value}
                </text>
              );
            }}
          />
        </Line>
      </LineChart>
      <figcaption className="sr-only">
        Overall score by session: {points.map((p) => `${shortDay(p.day)}: ${p.overall} (${READINESS_LABEL[p.readiness]})`).join("; ")}.
      </figcaption>
    </figure>
  );
}

// ───────────────────────────── time per week ─────────────────────────────

export interface WeekBar {
  idx: number;
  weekStart: string;
  minutes: number;
}

const isWeek = (v: unknown): v is WeekBar => typeof v === "object" && v !== null && "minutes" in v && "weekStart" in v;

function WeekTooltip(props: Partial<TooltipContentProps<number, string>>) {
  const p = payloadOf(props, isWeek);
  if (!p) return null;
  return (
    <ChartTooltipCard
      title={`Week of ${shortDay(p.weekStart)}`}
      rows={[{ key: "m", label: "minutes", value: String(p.minutes), color: "var(--viz-1)" }]}
    />
  );
}

/** Minutes practiced per week (Monday-start), the current week last. */
export function WeeklyTimeChart({ weeks, height = 180 }: { weeks: WeekBar[]; height?: number }) {
  const max = Math.max(0, ...weeks.map((w) => w.minutes));
  // clean minute ticks, at most 5
  const step = [15, 30, 60, 120, 240, 480].find((s) => Math.ceil(max / s) <= 4) ?? 960;
  const top = Math.max(step * 2, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const labelOf = new Map(weeks.map((w) => [w.idx, shortDay(w.weekStart)]));
  return (
    <figure className="flex flex-col gap-2">
      <BarChart
        responsive
        data={weeks}
        margin={{ top: 18, right: 8, bottom: 0, left: 0 }}
        style={{ width: "100%", height }}
        accessibilityLayer
      >
        <CartesianGrid stroke="var(--viz-grid)" vertical={false} />
        <XAxis
          dataKey="idx"
          type="category"
          tickFormatter={(v: number) => labelOf.get(v) ?? ""}
          tick={AXIS_TICK}
          axisLine={{ stroke: "var(--viz-axis)" }}
          tickLine={false}
          interval="preserveStartEnd"
          minTickGap={16}
          height={26}
        />
        <YAxis domain={[0, top]} ticks={ticks} tick={AXIS_TICK} axisLine={false} tickLine={false} width={34} allowDecimals={false} />
        <Tooltip content={<WeekTooltip />} cursor={{ fill: "var(--viz-band)" }} />
        <Bar dataKey="minutes" name="Minutes" fill="var(--viz-1)" radius={[4, 4, 0, 0]} maxBarSize={24} animationDuration={700}>
          <LabelList
            dataKey="minutes"
            content={(props) => {
              const { x, y, width, index, value } = props as { x?: number; y?: number; width?: number; index?: number; value?: number };
              if (index !== weeks.length - 1 || x == null || y == null || !value) return null;
              return (
                <text x={Number(x) + Number(width ?? 0) / 2} y={Number(y) - 6} textAnchor="middle" fill="var(--fg)" fontSize={12} fontWeight={600}>
                  {value}
                </text>
              );
            }}
          />
        </Bar>
      </BarChart>
      <figcaption className="sr-only">
        Minutes practiced per week: {weeks.map((w) => `week of ${shortDay(w.weekStart)}: ${w.minutes}`).join("; ")}.
      </figcaption>
    </figure>
  );
}
