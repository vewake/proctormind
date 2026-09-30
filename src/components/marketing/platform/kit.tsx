import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Shared bits for the platform sections. Server-safe (no hooks), so both the server section files and the
 * client illustration files can use them.
 */

/**
 * The dotted, inset "screen" every illustration sits in — the same well as the Features tiles. Decorative:
 * hidden from assistive tech, the copy next to it carries the meaning.
 */
export function Well({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      aria-hidden
      className={cn("relative overflow-hidden rounded-[20px] bg-surface-2/70 ring-1 ring-line ring-inset", className)}
    >
      <div className="absolute inset-0 bg-dots opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_80%)]" />
      <div className="relative h-full">{children}</div>
    </div>
  );
}

/** A floating white panel inside a Well (plan card, captions, diff …). */
export function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("rounded-2xl bg-surface shadow-soft ring-1 ring-line", className)}>{children}</div>;
}

/** Tiny uppercase label used inside illustrations. */
export function MicroLabel({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <p className={cn("text-micro font-semibold tracking-[0.06em] text-fg-subtle uppercase", className)}>{children}</p>
  );
}

/** Where a signed-out visitor goes instead of an in-app page. */
export function appHref(signedIn: boolean, href: string) {
  return signedIn ? href : "/signup";
}
