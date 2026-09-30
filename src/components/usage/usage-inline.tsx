"use client";
import * as React from "react";
import { Skeleton } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import type { UsageKind, UsageView } from "@/server/usage/types";
import { afterSentence, leftSentence, resetPhrase, usageTone } from "./format";
import { USAGE_ICON } from "./usage-meter";
import { useUsage } from "./use-usage";

/**
 * One line about a single allowance, for the setup page:
 * "7 of 25 fresh coding problems left today · resets in about 6 hours".
 * Renders nothing when that allowance doesn't apply on this server or the numbers can't be loaded.
 */
export function UsageInline({
  kind,
  initial,
  className,
}: {
  kind: UsageKind;
  initial?: UsageView | null;
  className?: string;
}) {
  const { usage, failed } = useUsage(initial);
  const row = usage?.rows.find((r) => r.kind === kind) ?? null;
  if (failed || (usage && !row)) return null;
  if (!usage || !row) return <Skeleton className={cn("h-4 w-64 max-w-full", className)} />;

  const tone = usageTone(row);
  const Icon = USAGE_ICON[kind];
  // only worth mentioning once some of it has been used
  const reset = row.left < row.limit ? resetPhrase(row.resetsAt, usage.at) : null;
  return (
    <p className={cn("flex items-start gap-1.5 text-caption text-pretty text-fg-muted", className)}>
      <Icon
        weight={tone === "ok" ? "regular" : "bold"}
        className={cn("mt-px size-3.5 shrink-0", tone === "ok" ? "text-fg-subtle" : "text-warning-fg")}
        aria-hidden
      />
      <span className="min-w-0">
        <span className={cn(tone !== "ok" && "font-medium text-warning-fg")}>{leftSentence(row)}</span>
        {reset && <> · {reset}</>}
        {tone === "out" && <>. {afterSentence(row)}</>}
      </span>
    </p>
  );
}
