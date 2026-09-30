import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "@/components/icons";
import { cn } from "@/lib/utils";

/** Page header shared by the Labs pages: back link, title, one-line description, optional controls on the right. */
export function LabHeader({
  title,
  description,
  aside,
  className,
}: {
  title: string;
  description: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between", className)}>
      <div className="min-w-0">
        <Link
          href="/labs"
          className="mb-3 inline-flex items-center gap-1.5 rounded-full text-small font-medium text-fg-muted transition-colors hover:text-fg"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          Labs
        </Link>
        <h1 className="text-display-sm font-semibold tracking-[-0.035em] text-balance text-fg sm:text-display">{title}</h1>
        <p className="mt-2 max-w-2xl text-body-lg text-pretty text-fg-muted">{description}</p>
      </div>
      {aside && <div className="flex shrink-0 flex-wrap items-center gap-2">{aside}</div>}
    </header>
  );
}

/** "You can't do this well on a phone" hint, shown only on small screens. */
export function LargerScreenHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-small text-fg-muted sm:hidden">{children}</p>
  );
}
