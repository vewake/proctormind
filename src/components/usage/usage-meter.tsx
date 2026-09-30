"use client";
import * as React from "react";
import {
  ChatCircleDots,
  Code2,
  Gauge,
  Mic,
  Play,
  TriangleAlert,
  Volume2,
  type IconType,
} from "@/components/icons";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import type { UsageKind, UsageRow, UsageView } from "@/server/usage/types";
import { afterSentence, capitalize, leftSentence, leftShare, leftValue, resetPhrase, usageTone, type UsageTone } from "./format";
import { useUsage } from "./use-usage";

export const USAGE_ICON: Record<UsageKind, IconType> = {
  coding: Code2,
  questions: ChatCircleDots,
  speaking: Volume2,
  listening: Mic,
  sessions: Play,
};

/** Fill + same-ramp track per state; the state also shows as text and an icon, never colour alone. */
const TONE: Record<UsageTone, { fill: string; track: string }> = {
  ok: { fill: "bg-accent", track: "bg-accent-soft" },
  low: { fill: "bg-warning", track: "bg-warning-soft" },
  out: { fill: "bg-warning", track: "bg-warning-soft" },
};

function summary(rows: UsageRow[]): string {
  const out = rows.find((r) => usageTone(r) === "out");
  if (out) return `${out.label} used up for today.`;
  const low = rows.find((r) => usageTone(r) === "low");
  if (low) return `Running low on ${low.label.toLowerCase()}.`;
  if (rows.every((r) => r.left >= r.limit)) return "Everything is available today.";
  return "Plenty left for today.";
}

function MeterRow({ row, now }: { row: UsageRow; now: string }) {
  const tone = usageTone(row);
  const colors = TONE[tone];
  const reset = tone === "ok" ? null : resetPhrase(row.resetsAt, now);
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-small text-fg">{row.label}</span>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 text-small font-medium tabular-nums",
            tone === "ok" ? "text-fg" : "text-warning-fg",
          )}
        >
          {tone !== "ok" && <TriangleAlert weight="bold" className="size-3.5 self-center" aria-hidden />}
          {leftValue(row)}
        </span>
      </div>
      <div
        role="meter"
        aria-label={row.label}
        aria-valuemin={0}
        aria-valuemax={row.limit}
        aria-valuenow={Math.max(0, row.left)}
        aria-valuetext={leftSentence(row)}
        className={cn("h-1.5 w-full overflow-hidden rounded-full", colors.track)}
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500 ease-out", colors.fill)}
          style={{ width: `${Math.round(leftShare(row) * 100)}%` }}
        />
      </div>
      {tone !== "ok" && (
        <p className="text-caption text-pretty text-fg-muted">
          {reset ? `${capitalize(reset)}. ` : ""}
          {tone === "out" && afterSentence(row)}
        </p>
      )}
    </li>
  );
}

/**
 * "What you have left today": a compact card with one small bar per daily allowance (fresh questions, voice
 * minutes, new sessions). Pass `initial` from a server component (getUsage) to skip the fetch; otherwise it
 * loads GET /api/usage once. Renders nothing if the numbers can't be loaded or nothing applies on this server.
 */
export function UsageMeter({
  initial,
  kinds,
  title = "What you have left today",
  headingAs: Heading = "h2",
  columns = false,
  className,
}: {
  initial?: UsageView | null;
  /** only these allowances, in this order (default: all that apply) */
  kinds?: UsageKind[];
  title?: string;
  /** h3 when the card sits under a section heading (e.g. the profile page) */
  headingAs?: "h2" | "h3";
  /** lay the rows out in columns from `sm` up (wide placements like the dashboard) */
  columns?: boolean;
  className?: string;
}) {
  const { usage, failed } = useUsage(initial);
  if (failed) return null;
  const rows = usage
    ? kinds
      ? kinds.map((k) => usage.rows.find((r) => r.kind === k)).filter((r): r is UsageRow => r != null)
      : usage.rows
    : null;
  if (rows && rows.length === 0) return null;
  const titleId = `usage-${title.replace(/\W+/g, "-").toLowerCase()}`;

  return (
    <Card className={cn("flex flex-col p-5", className)} aria-labelledby={titleId} aria-busy={!rows || undefined} role="region">
      <div className="flex items-center gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted">
          <Gauge weight="duotone" className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <Heading id={titleId} className="text-body font-semibold text-fg">
            {title}
          </Heading>
          {rows ? (
            <p className="truncate text-caption text-fg-muted">{summary(rows)}</p>
          ) : (
            <Skeleton className="mt-1 h-3 w-36" />
          )}
        </div>
      </div>

      {rows && usage ? (
        <ul className={cn("mt-5 gap-4", columns ? "grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3" : "flex flex-col")}>
          {rows.map((r) => (
            <MeterRow key={r.kind} row={r} now={usage.at} />
          ))}
        </ul>
      ) : (
        <div className={cn("mt-5 gap-4", columns ? "grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3" : "flex flex-col")} aria-hidden>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <div className="flex justify-between">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-3.5 w-14" />
              </div>
              <Skeleton className="h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      )}

      <p className="mt-5 border-t border-line pt-3.5 text-caption text-pretty text-fg-subtle">
        Each allowance refreshes 24 hours after you first use it. Counts are approximate.
      </p>
    </Card>
  );
}
