import * as React from "react";
import { cn } from "@/lib/utils";
import { CommandPalette } from "@/components/command/command-palette";
import { AppHeader, type ShellUser } from "./app-header";

/**
 * The signed-in page frame: skip link, sticky app header, centred main column. Used by the (app) layout and by
 * the setup page (/interview/new), which lives outside that group so it can't collide with /interview/[id].
 */
export function AppFrame({
  user,
  children,
  className,
}: {
  user: ShellUser;
  children: React.ReactNode;
  /** extra classes for <main> (e.g. more bottom room for a sticky mobile bar) */
  className?: string;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-[60] rounded-full bg-fg px-4 py-2 text-small text-canvas focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <AppHeader user={user} />
      <CommandPalette user={user} />
      <main id="main" className={cn("mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10", className)}>
        {children}
      </main>
    </div>
  );
}
