"use client";
import * as React from "react";
import { Moon, Sun } from "@/components/icons";
import { cn } from "@/lib/utils";
import { useTheme } from "./use-theme";

// re-exported so existing `import { useIsDark } from "@/components/ui"` keeps working
export { useIsDark, toggleTheme, setTheme, useTheme } from "./use-theme";

/** Round icon button that flips the colour theme. */
export function ThemeToggle({ className }: { className?: string }) {
  const { dark, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className={cn(
        "inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg",
        className,
      )}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}
