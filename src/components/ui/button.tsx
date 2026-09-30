import * as React from "react";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";
import { Spinner } from "./spinner";

/**
 * Buttons. ONE filled primary per context — never mix the two on one screen:
 *
 * - In the app (dashboard, setup, profile, report, interview room): `primary` — a filled `accent-solid` pill with
 *   white text (AA ≥ 4.5:1 in both themes). Use it for the single main action of a view ("Start session",
 *   "Save changes"); everything else is `secondary`, `outline` or `ghost`.
 * - Marketing, auth, onboarding and full-screen status pages (404 / error): `contrast` — the Apple-style black
 *   pill (white in dark mode). These surfaces sit on a coloured mesh where the blurple fill would compete.
 *
 * `danger` is for irreversible actions only (end interview, delete). `link` is inline text.
 */
type Variant = "primary" | "secondary" | "ghost" | "outline" | "danger" | "contrast" | "link";
type Size = "sm" | "md" | "lg" | "icon" | "icon-sm";

const variants: Record<Variant, string> = {
  primary:
    "bg-accent-solid text-white shadow-[0_1px_0_rgb(255_255_255/0.18)_inset,0_1px_2px_rgb(0_0_0/0.12)] hover:bg-accent-solid-hover",
  /** Apple-style black pill (white in dark mode) — marketing / auth / onboarding primary */
  contrast: "bg-fg text-canvas hover:opacity-90",
  secondary: "bg-surface text-fg border border-line shadow-soft hover:bg-surface-2",
  outline: "border border-line-strong text-fg hover:bg-surface-2",
  ghost: "text-fg-muted hover:text-fg hover:bg-surface-2",
  danger: "bg-danger-solid text-white hover:opacity-90",
  link: "text-accent underline-offset-4 hover:underline px-0 h-auto",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-small gap-1.5",
  md: "h-10 px-4 text-body gap-2",
  lg: "h-12 px-6 text-body-lg gap-2",
  icon: "size-10",
  "icon-sm": "size-8",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "primary", size = "md", loading, asChild, disabled, children, ...props },
  ref,
) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full font-medium tracking-[-0.01em] whitespace-nowrap transition-[background,color,opacity,box-shadow,transform] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading && <Spinner className="size-4" />}
          {children}
        </>
      )}
    </Comp>
  );
});
