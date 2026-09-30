import * as React from "react";
import { cn } from "@/lib/utils";
import { Eyebrow } from "./misc";

/**
 * The page H1 — one size everywhere in the app (30 px on phones, 36 px from `sm`), tight tracking.
 * Marketing and onboarding keep their own larger display headings.
 */
export const PageTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  function PageTitle({ className, ...props }, ref) {
    return (
      <h1
        ref={ref}
        className={cn("text-display-sm font-semibold tracking-[-0.035em] text-balance text-fg sm:text-display", className)}
        {...props}
      />
    );
  },
);

/** Eyebrow + PageTitle + one-line description, with optional actions on the right (stacked on phones). */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && <Eyebrow className="mb-2">{eyebrow}</Eyebrow>}
        <PageTitle>{title}</PageTitle>
        {description && <div className="mt-2 text-body-lg text-pretty text-fg-muted">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
