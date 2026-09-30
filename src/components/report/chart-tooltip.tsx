"use client";
import * as React from "react";

/**
 * Tooltip card for recharts `content`. Values lead (strong), labels follow; rows are keyed
 * with a short stroke of the series color. Text never wears the series color.
 */
export interface TooltipRow {
  key: string;
  label: string;
  value: string;
  color?: string;
}

export function ChartTooltipCard({ title, rows }: { title?: React.ReactNode; rows: TooltipRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="pointer-events-none min-w-36 rounded-xl border border-line bg-surface/95 px-3 py-2.5 text-caption shadow-lift backdrop-blur-sm">
      {title != null && <div className="mb-1.5 text-micro font-medium text-fg-muted">{title}</div>}
      <div className="flex flex-col gap-1">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center gap-2">
            {r.color && <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden />}
            <span className="font-semibold text-fg tabular-nums">{r.value}</span>
            <span className="text-fg-muted">{r.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
