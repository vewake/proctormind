"use client";
import * as React from "react";
import { CircleAlert, Eye, EyeOff } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Password input with an accessible show/hide toggle. */
export const PasswordInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function PasswordInput({ className, ...props }, ref) {
    const [visible, setVisible] = React.useState(false);
    return (
      <div className="relative">
        <Input ref={ref} type={visible ? "text" : "password"} className={cn("pr-11", className)} {...props} />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute top-1/2 right-1.5 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    );
  },
);

export function FormAlert({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl bg-danger-soft px-3.5 py-3 text-small leading-snug text-danger-fg"
    >
      <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Error text for a field, with an id so the input can point at it via aria-describedby. */
export function fieldError(id: string, message: string | undefined) {
  return message ? <span id={`${id}-error`}>{message}</span> : undefined;
}

export function describedBy(id: string, message: string | undefined, hintId?: string) {
  return message ? `${id}-error` : hintId;
}

/** Turns a thrown value from `api()` into a sentence for the user. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status >= 500) return "Something went wrong on our side. Please try again in a moment.";
    return err.message;
  }
  return "We couldn’t reach ProctorMind. Check your connection and try again.";
}

/**
 * Tiny form-state helper: values, per-field touched flags and a submitted flag, so errors show
 * after a field is left (or on submit) and then update live as the user fixes them.
 */
export function useFormState<K extends string>(
  initial: Record<K, string>,
  validate: (v: Record<K, string>) => Partial<Record<K, string>>,
) {
  const [values, setValues] = React.useState(initial);
  const [touched, setTouched] = React.useState<Partial<Record<K, boolean>>>({});
  const [submitted, setSubmitted] = React.useState(false);
  const errors = validate(values);
  const visible = (k: K) => (touched[k] || submitted ? errors[k] : undefined);
  const bind = (k: K) => ({
    name: k,
    value: values[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value })),
    // leaving an empty field isn't an error yet; submitting is
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
      if (e.target.value.trim()) setTouched((t) => ({ ...t, [k]: true }));
    },
    "aria-invalid": visible(k) ? true : undefined,
  });
  return { values, errors, visible, bind, setSubmitted };
}
