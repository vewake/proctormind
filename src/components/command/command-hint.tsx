"use client";
import { Search } from "@/components/icons";
import { cn } from "@/lib/utils";
import { openCommandPalette, useIsApple } from "./store";

/**
 * Header button that opens the command palette: a "⌘K" pill (Ctrl K off Apple devices) from `sm` up, "Search ⌘K"
 * from `xl`, a round search icon on phones. Needs <CommandPalette/> mounted in the same frame.
 */
export function CommandHint({ className }: { className?: string }) {
  const apple = useIsApple();
  const combo = apple ? "⌘K" : "Ctrl K";
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      aria-label="Search and commands"
      aria-keyshortcuts={apple ? "Meta+K" : "Control+K"}
      title={`Search and commands (${combo})`}
      className={cn(
        "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg",
        "sm:h-8 sm:w-auto sm:border sm:border-line sm:bg-surface sm:pr-1.5 sm:pl-2.5 sm:shadow-soft sm:hover:border-line-strong sm:hover:bg-surface",
        className,
      )}
    >
      <Search className="size-[18px] sm:size-4" aria-hidden />
      <span className="hidden text-small xl:inline">Search</span>
      <kbd
        className="hidden h-5 items-center rounded-md border border-line-strong bg-surface-2 px-1.5 font-mono text-micro text-fg-muted sm:inline-flex"
        aria-hidden
      >
        {combo}
      </kbd>
    </button>
  );
}
