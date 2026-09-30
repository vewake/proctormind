"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { homeFor } from "@/components/shell/safe-next";
import { api } from "@/lib/api";
import type { UserView } from "@/lib/types";
import {
  EMAIL_RE,
  FormAlert,
  PasswordInput,
  describedBy,
  errorMessage,
  fieldError,
  useFormState,
} from "../_components/form-kit";

type Fields = "email" | "password";

function validate(v: Record<Fields, string>) {
  const e: Partial<Record<Fields, string>> = {};
  if (!v.email.trim()) e.email = "Enter your email address";
  else if (!EMAIL_RE.test(v.email.trim())) e.email = "That doesn’t look like an email address";
  if (!v.password) e.password = "Enter your password";
  return e;
}

export function LoginForm({ next }: { next: string | null }) {
  const router = useRouter();
  const form = useFormState<Fields>({ email: "", password: "" }, validate);
  const [pending, setPending] = React.useState(false);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    form.setSubmitted(true);
    setServerError(null);
    if (form.errors.email) return emailRef.current?.focus();
    if (form.errors.password) return passwordRef.current?.focus();

    setPending(true);
    try {
      const { user } = await api<{ user: UserView }>("/api/auth/login", {
        body: { email: form.values.email.trim(), password: form.values.password },
      });
      router.replace(next ?? homeFor(user));
      router.refresh();
    } catch (err) {
      setServerError(errorMessage(err));
      setPending(false);
      passwordRef.current?.select();
    }
  }

  const emailErr = form.visible("email");
  const passwordErr = form.visible("password");
  const signupHref = next ? `/signup?next=${encodeURIComponent(next)}` : "/signup";

  return (
    <>
      <div className="rounded-3xl border border-line bg-surface p-6 shadow-lift sm:p-8">
        <h1 className="text-display-sm leading-tight font-semibold tracking-[-0.035em]">Welcome back</h1>
        <p className="mt-2 text-body-lg text-pretty text-fg-muted">Sign in to pick up where you left off.</p>

        <form noValidate onSubmit={onSubmit} className="mt-8 space-y-5">
          {serverError && <FormAlert>{serverError}</FormAlert>}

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

          <Field label="Password" htmlFor="password" error={fieldError("password", passwordErr)}>
            <PasswordInput
              ref={passwordRef}
              id="password"
              autoComplete="current-password"
              placeholder="Your password"
              className="h-11"
              aria-describedby={describedBy("password", passwordErr)}
              {...form.bind("password")}
            />
          </Field>

          <Button type="submit" variant="contrast" size="lg" loading={pending} className="w-full">
            {pending ? "Signing in…" : "Sign in"}
            {!pending && <ArrowRight />}
          </Button>
        </form>
      </div>

      <p className="mt-6 text-center text-body text-pretty text-fg-muted">
        New to ProctorMind?{" "}
        <Link href={signupHref} className="font-medium text-accent underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
