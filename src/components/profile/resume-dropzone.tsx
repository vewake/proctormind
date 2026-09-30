"use client";
import * as React from "react";
import { motion } from "motion/react";
import { FileUp } from "@/components/icons";
import { cn } from "@/lib/utils";
import { ACCEPT_ATTR, ACCEPT_ATTR_TEXT } from "./labels";

/**
 * Large drag-and-drop target for a resume file. Click / Enter / Space opens the file picker.
 * Pasting a file (Cmd/Ctrl+V) while it's focused also works.
 */
export function ResumeDropzone({
  onFile,
  disabled,
  compact,
  className,
  id,
  acceptImages = true,
}: {
  onFile: (file: File) => void;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  id?: string;
  /** whether image files (PNG/JPG) are accepted */
  acceptImages?: boolean;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [over, setOver] = React.useState(false);
  const depth = React.useRef(0);
  const hintId = React.useId();

  const pick = () => {
    if (!disabled) inputRef.current?.click();
  };
  const take = (files: FileList | null | undefined) => {
    const f = files?.[0];
    if (f && !disabled) onFile(f);
  };

  return (
    <div
      id={id}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-describedby={hintId}
      aria-label="Upload your resume: drop a file here, or press Enter to browse"
      onClick={pick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      }}
      onPaste={(e) => take(e.clipboardData?.files)}
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current++;
        setOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = disabled ? "none" : "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        take(e.dataTransfer.files);
      }}
      className={cn(
        "group relative isolate flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-[1.5px] border-dashed text-center transition-[border-color,background-color,box-shadow] duration-200 outline-none select-none",
        "focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent-soft",
        compact ? "gap-3 px-6 py-8" : "gap-5 px-6 py-12 sm:py-16",
        over
          ? "border-accent bg-accent-soft shadow-[0_0_0_6px_var(--accent-soft)]"
          : "border-line-strong bg-surface hover:border-accent/60 hover:bg-surface-2/60",
        disabled && "pointer-events-none opacity-60",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-dots opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />

      <motion.div
        aria-hidden
        animate={over ? { y: -6, scale: 1.04 } : { y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 26 }}
        className="relative"
      >
        {/* fanned stack of documents */}
        <div className={cn("relative", compact ? "h-14 w-12" : "h-20 w-16")}>
          <span className="absolute inset-0 -rotate-12 rounded-xl border border-line bg-surface-2 shadow-soft transition-transform duration-300 group-hover:-rotate-[16deg]" />
          <span className="absolute inset-0 rotate-12 rounded-xl border border-line bg-surface-2 shadow-soft transition-transform duration-300 group-hover:rotate-[16deg]" />
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-xl border border-line bg-surface shadow-lift">
            <FileUp weight="duotone" className={cn("text-accent", compact ? "size-6" : "size-7")} />
          </span>
        </div>
      </motion.div>

      <div className="space-y-1.5">
        <p className={cn("font-semibold tracking-[-0.015em] text-fg", compact ? "text-body-lg" : "text-lg")}>
          {over ? "Drop to upload" : "Drop your resume here"}
        </p>
        <p className="text-small text-fg-muted">
          or <span className="font-medium text-accent underline-offset-4 group-hover:underline">browse your files</span>
        </p>
        <p id={hintId} className="text-caption text-fg-subtle">
          {acceptImages ? "PDF, DOCX, TXT or an image" : "PDF, DOCX or TXT"} · up to 5 MB
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={acceptImages ? ACCEPT_ATTR : ACCEPT_ATTR_TEXT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
