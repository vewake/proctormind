"use client";
import * as React from "react";
import { motion, useReducedMotion } from "motion/react";
import { Check, FileText } from "@/components/icons";
import type { ResumeProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatBytes } from "./labels";

/** Stylised page being scanned — skeleton lines light up as the beam passes. */
function ScanningPage({ active }: { active: boolean }) {
  const reduce = useReducedMotion();
  const rows = [
    { w: "55%", accent: true },
    { w: "80%" },
    { w: "38%" },
    { gap: true },
    { w: "30%", accent: true },
    { w: "92%" },
    { w: "86%" },
    { w: "70%" },
    { gap: true },
    { w: "34%", accent: true },
    { w: "88%" },
    { w: "76%" },
    { w: "64%" },
  ];
  return (
    <div
      aria-hidden
      className="relative h-56 w-44 shrink-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-lift"
    >
      <div className="space-y-2 p-4">
        {rows.map((r, i) =>
          r.gap ? (
            <div key={i} className="h-1.5" />
          ) : (
            <motion.div
              key={i}
              className={cn("h-1.5 rounded-full", r.accent ? "bg-accent/35" : "bg-surface-3")}
              style={{ width: r.w }}
              initial={{ opacity: 0.35 }}
              animate={active && !reduce ? { opacity: [0.35, 1, 0.35] } : { opacity: 1 }}
              transition={{ duration: 1.8, repeat: active ? Infinity : 0, delay: i * 0.11, ease: "easeInOut" }}
            />
          ),
        )}
      </div>
      {active && !reduce && (
        <motion.div
          className="absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-accent/20 to-transparent"
          initial={{ top: "-20%" }}
          animate={{ top: ["-20%", "100%"] }}
          transition={{ duration: 1.8, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" }}
        >
          <div className="absolute inset-x-0 top-1/2 h-px bg-accent/70 shadow-[0_0_12px_var(--accent)]" />
        </motion.div>
      )}
    </div>
  );
}

/** Upload + "reading your resume" state. */
export function ResumeParsing({
  phase,
  progress,
  fileName,
  fileSize,
  sample,
  className,
}: {
  phase: "uploading" | "reading";
  progress: number;
  fileName: string | null;
  fileSize: number | null;
  sample?: boolean;
  className?: string;
}) {
  const uploading = phase === "uploading";
  const pct = Math.round(progress * 100);

  return (
    <div
      className={cn(
        "flex flex-col items-center gap-8 rounded-3xl border border-line bg-surface p-6 shadow-soft sm:flex-row sm:items-center sm:p-8",
        className,
      )}
    >
      <ScanningPage active />
      <div className="w-full min-w-0 flex-1">
        <div className="flex items-center gap-2 text-caption text-fg-muted">
          <FileText className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{sample ? "Sample resume (fictional)" : fileName}</span>
          {fileSize ? <span className="shrink-0 text-fg-subtle">· {formatBytes(fileSize)}</span> : null}
        </div>
        <h2 className="mt-2 text-xl font-semibold tracking-[-0.02em]">
          {uploading ? "Uploading your resume" : "Reading your resume"}
        </h2>
        <p className="sr-only" aria-live="polite">
          {uploading ? `Uploading ${pct}%` : "Reading your resume"}
        </p>
        <div className="mt-6 h-1 w-full overflow-hidden rounded-full bg-surface-3">
          {uploading ? (
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
              style={{ width: `${pct}%` }}
            />
          ) : (
            <motion.div
              className="h-full w-1/3 rounded-full bg-brand"
              initial={{ x: "-100%" }}
              animate={{ x: "300%" }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
            />
          )}
        </div>
        <p className="mt-3 text-caption text-fg-subtle tabular-nums">
          {uploading ? `${pct}% uploaded` : "This usually takes a few seconds."}
        </p>
      </div>
    </div>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** Post-parse confirmation: what was found, then the caller's actions. */
export function ParseResult({
  resume,
  fileName,
  className,
  children,
}: {
  resume: ResumeProfile;
  fileName: string | null;
  className?: string;
  children?: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const counts = [
    plural(resume.skills.length, "skill"),
    plural(resume.projects.length, "project"),
    plural(resume.experience.length, "role"),
  ];
  return (
    <div className={cn("rounded-3xl border border-line bg-surface p-6 shadow-soft sm:p-8", className)}>
      <div className="flex items-center gap-3">
        <motion.span
          initial={reduce ? false : { scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 22 }}
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-fg"
        >
          <Check weight="bold" className="size-5" aria-hidden />
        </motion.span>
        <div className="min-w-0 flex-1">
          <p className="text-lead font-semibold tracking-[-0.015em]" role="status">
            Found {counts[0]}, {counts[1]} and {counts[2]}
          </p>
          {fileName && <p className="truncate text-caption text-fg-subtle">{fileName}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}
