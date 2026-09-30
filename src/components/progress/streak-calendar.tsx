"use client";
import * as React from "react";
import { cn } from "@/lib/utils";
import { longDay, monthOf, type HabitDay } from "@/lib/progress";

/** questions answered → ramp step (0 = none) */
export function heatStep(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

const ROW_LABELS = ["Mon", "", "Wed", "", "Fri", "", ""];

/**
 * GitHub-style practice calendar: one column per week (Monday on top), one square per day, shaded by how
 * many questions were answered. Hover a day for the count; an sr-only list carries the same data.
 */
export function StreakCalendar({ days }: { days: HabitDay[] }) {
  const weeks = Math.ceil(days.length / 7);
  const [hover, setHover] = React.useState<{ day: HabitDay; x: number; y: number } | null>(null);
  const gridRef = React.useRef<HTMLDivElement>(null);

  const show = (day: HabitDay, el: HTMLElement) => {
    const grid = gridRef.current;
    if (!grid || day.future) return setHover(null);
    const g = grid.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    setHover({ day, x: r.left - g.left + r.width / 2, y: r.top - g.top });
  };

  const active = days.filter((d) => d.count > 0);
  return (
    <div className="pm-heat flex flex-col gap-2.5">
      <div
        ref={gridRef}
        className="relative grid w-full gap-[3px]"
        style={{ gridTemplateColumns: `auto repeat(${weeks}, minmax(0, 1fr))`, maxWidth: weeks * 19 + 34 }}
        onPointerLeave={() => setHover(null)}
        aria-hidden
      >
        {/* month labels (row 1) */}
        {Array.from({ length: weeks }, (_, w) => {
          const first = days[w * 7].date;
          const label = w === 0 ? (Number(first.slice(8)) <= 7 ? monthOf(first) : "") : monthOf(first) !== monthOf(days[(w - 1) * 7].date) ? monthOf(first) : "";
          return (
            <span
              key={`m-${first}`}
              className="h-4 overflow-visible text-micro leading-4 whitespace-nowrap text-fg-subtle"
              style={{ gridColumn: w + 2, gridRow: 1 }}
            >
              {label}
            </span>
          );
        })}
        {/* weekday labels (column 1) */}
        {ROW_LABELS.map((l, r) => (
          <span
            key={`d-${r}`}
            className="flex items-center pr-1.5 text-micro leading-none text-fg-subtle max-sm:hidden"
            style={{ gridColumn: 1, gridRow: r + 2 }}
          >
            {l}
          </span>
        ))}
        {days.map((d, i) => {
          const step = heatStep(d.count);
          return (
            <span
              key={d.date}
              data-heat={step}
              onPointerEnter={(e) => show(d, e.currentTarget)}
              className={cn("aspect-square w-full rounded-[3px]", d.future && "invisible")}
              style={{ gridColumn: Math.floor(i / 7) + 2, gridRow: (i % 7) + 2, background: `var(--heat-${step})` }}
            />
          );
        })}
        {hover && (
          <span
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-line bg-surface/95 px-2.5 py-1.5 text-caption whitespace-nowrap text-fg shadow-lift backdrop-blur-sm"
            style={{ left: hover.x, top: hover.y - 6 }}
          >
            <span className="font-semibold">{hover.day.count || "No"}</span>{" "}
            <span className="text-fg-muted">
              {hover.day.count === 1 ? "question" : "questions"} · {longDay(hover.day.date)}
            </span>
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 text-micro text-fg-subtle" aria-hidden>
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((s) => (
          <span key={s} data-heat={s} className="size-[11px] rounded-[3px]" style={{ background: `var(--heat-${s})` }} />
        ))}
        <span>More</span>
      </div>
      <p className="sr-only">
        {active.length === 0
          ? "No questions answered in this period."
          : `Days with practice: ${active.map((d) => `${longDay(d.date)}, ${d.count} ${d.count === 1 ? "question" : "questions"}`).join("; ")}.`}
      </p>
    </div>
  );
}
