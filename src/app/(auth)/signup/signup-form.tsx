"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import type { UserView } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  EMAIL_RE,
  FormAlert,
  PasswordInput,
  describedBy,
  errorMessage,
  fieldError,
  useFormState,
} from "../_components/form-kit";

type Fields = "name" | "email" | "password";
const MIN_PASSWORD = 8;

function validate(v: Record<Fields, string>) {
  const e: Partial<Record<Fields, string>> = {};
  if (!v.name.trim()) e.name = "Tell us what to call you";
  else if (v.name.trim().length > 80) e.name = "Keep it under 80 characters";
  if (!v.email.trim()) e.email = "Enter your email address";
  else if (!EMAIL_RE.test(v.email.trim())) e.email = "That doesn’t look like an email address";
  if (!v.password) e.password = "Choose a password";
  else if (v.password.length < MIN_PASSWORD) e.password = `Use at least ${MIN_PASSWORD} characters`;
  return e;
}

export function SignupForm({ next }: { next: string | null }) {
  const router = useRouter();
  const form = useFormState<Fields>({ name: "", email: "", password: "" }, validate);
  const [pending, setPending] = React.useState(false);
  const [serverError, setServerError] = React.useState<{ message: string; exists: boolean } | null>(null);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    form.setSubmitted(true);
    setServerError(null);
    if (form.errors.name) return nameRef.current?.focus();
    if (form.errors.email) return emailRef.current?.focus();
    if (form.errors.password) return passwordRef.current?.focus();

    setPending(true);
    try {
      await api<{ user: UserView }>("/api/auth/signup", {
        body: {
          name: form.values.name.trim(),
          email: form.values.email.trim(),
          password: form.values.password,
        },
      });
      router.replace("/onboarding");
      router.refresh();
    } catch (err) {
      const exists = err instanceof ApiError && err.status === 409;
      setServerError({ message: errorMessage(err), exists });
      setPending(false);
      if (exists) emailRef.current?.focus();
    }
  }

  const nameErr = form.visible("name");
  const emailErr = form.visible("email");
  const passwordErr = form.visible("password");
  const longEnough = form.values.password.length >= MIN_PASSWORD;
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : "/login";

  return (
    <>
      <div className="rounded-3xl border border-line bg-surface p-6 shadow-lift sm:p-8">
        <h1 className="text-display-sm leading-tight font-semibold tracking-[-0.035em]">Create your account</h1>
        <p className="mt-2 text-body-lg text-pretty text-fg-muted">Free for practice. Your first session is a few minutes away.</p>

        <form noValidate onSubmit={onSubmit} className="mt-8 space-y-5">
          {serverError && (
            <FormAlert>
              {serverError.message}
              {serverError.exists && (
                <>
                  {" "}
                  <Link href={loginHref} className="font-medium underline underline-offset-2">
                    Sign in instead
                  </Link>
                </>
              )}
            </FormAlert>
          )}

          <Field label="Full name" htmlFor="name" error={fieldError("name", nameErr)}>
            <Input
              ref={nameRef}
              id="name"
              autoComplete="name"
              placeholder="Your name"
              className="h-11"
              aria-describedby={describedBy("name", nameErr)}
              {...form.bind("name")}
            />
          </Field>

          <Field label="Email" htmlFor="email" error={fieldError("email", emailErr)}>
            <Input
              ref={emailRef}
              id="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@example.com"
              className="h-11"
              aria-describedby={describedBy("email", emailErr)}
              {...form.bind("email")}
            />
          </Field>

          <Field
            label="Password"
            htmlFor="password"
            error={fieldError("password", passwordErr)}
            hint={
              <span id="password-hint" className="inline-flex items-center gap-1.5">
                <Check
                  weight="bold"
                  className={cn("size-3.5 transition-colors", longEnough ? "text-success-fg" : "text-fg-subtle/60")}
                  aria-hidden
                />
                At least {MIN_PASSWORD} characters
              </span>
            }
          >
            <PasswordInput
              ref={passwordRef}
              id="password"
              autoComplete="new-password"
              placeholder="Create a password"
              className="h-11"
              aria-describedby={describedBy("password", passwordErr, "password-hint")}
              {...form.bind("password")}
            />
          </Field>

          <Button type="submit" variant="contrast" size="lg" loading={pending} className="w-full">
            {pending ? "Creating account…" : "Create account"}
            {!pending && <ArrowRight />}
          </Button>
        </form>
      </div>

      <p className="mt-6 text-center text-body text-pretty text-fg-muted">
        Already have an account?{" "}
        <Link href={loginHref} className="font-medium text-accent underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
