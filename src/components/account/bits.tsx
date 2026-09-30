"use client";
import * as React from "react";
import { CircleAlert, Eye, EyeOff } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Plain-language message for a failed request. */
export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.status >= 500 ? "Something went wrong on our side. Please try again." : err.message;
  return "We couldn't reach ProctorMind. Check your connection and try again.";
}

/** One settings block: title + one-line description on the left (stacked on phones), content on the right. */
export function AccountSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const headingId = `${id}-title`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className="grid scroll-mt-24 gap-4 border-t border-line py-8 sm:py-10 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12"
    >
      <div>
        <h2 id={headingId} className="text-body-lg font-semibold tracking-[-0.015em] text-fg">
          {title}
        </h2>
        <p className="mt-1 max-w-sm text-small text-pretty text-fg-muted">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** Inline error under a form. */
export function FormError({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      role="alert"
      className={cn("flex items-start gap-2.5 rounded-2xl bg-danger-soft px-4 py-3 text-small leading-snug text-danger-fg", className)}
    >
      <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
      <p className="min-w-0">{children}</p>
    </div>
  );
}

/** Password field with a show / hide toggle. */
export const PasswordInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">
>(function PasswordInput({ className, ...props }, ref) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input
        ref={ref}
        type={visible ? "text" : "password"}
        spellCheck={false}
        autoCapitalize="none"
        className={cn("pr-11", className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
      >
        {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
});

const subscribeNever = () => () => {};

/**
 * A date (and optionally time) in the viewer's own locale and time zone. The server can't know either, so
 * it renders the plain UTC date and the browser swaps in the local text after hydration.
 */
export function LocalTime({ iso, withTime = false, className }: { iso: string; withTime?: boolean; className?: string }) {
  const client = React.useSyncExternalStore(subscribeNever, () => true, () => false);
  const d = new Date(iso);
  const text = client
    ? d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
      })
    : iso.slice(0, 10);
  return (
    <time dateTime={iso} className={className}>
      {text}
    </time>
  );
}
