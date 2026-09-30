"use client";
import * as React from "react";
import { Check } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * Toggle chip for multi-select filters (question types, topics). A real <button aria-pressed>, so it is
 * keyboard- and screen-reader-friendly; wrap a set in `role="group"` with a label.
 */
export const ToggleChip = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> & {
    pressed: boolean;
    onPressedChange?: (pressed: boolean) => void;
    icon?: React.ReactNode;
    size?: "sm" | "md";
  }
>(function ToggleChip({ pressed, onPressedChange, icon, size = "md", className, children, onClick, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={pressed}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onPressedChange?.(!pressed);
      }}
      className={cn(
        "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border font-medium transition-[background,border-color,color,box-shadow] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 [&_svg]:size-3.5 [&_svg]:shrink-0",
        size === "sm" ? "h-7 px-2.5 text-caption" : "h-9 px-3.5 text-small",
        pressed
          ? "border-accent/50 bg-accent-soft text-fg shadow-[0_0_0_1px_var(--accent)_inset]"
          : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg",
        className,
      )}
      {...props}
    >
      {pressed ? <Check weight="bold" className="text-accent" aria-hidden /> : icon}
      <span className="truncate">{children}</span>
    </button>
  );
});
