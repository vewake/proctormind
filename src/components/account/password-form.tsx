"use client";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/input";
import { api } from "@/lib/api";
import { FormError, PasswordInput, errorText } from "./bits";
import { MIN_PASSWORD_LENGTH, newPasswordProblem, type ChangePasswordResponse, type DeviceSession } from "./types";

/** Current + new password. On success every other device is signed out; this one stays. */
export function PasswordForm({ email, onChanged }: { email: string; onChanged: (sessions: DeviceSession[]) => void }) {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [errors, setErrors] = React.useState<{ current?: string; next?: string; form?: string }>({});
  const [saving, setSaving] = React.useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = {
      current: current ? undefined : "Enter your current password.",
      next: newPasswordProblem(current, next) ?? undefined,
    };
    setErrors(found);
    if (found.current || found.next) return;
    setSaving(true);
    try {
      const res = await api<ChangePasswordResponse>("/api/account/password", {
        method: "POST",
        body: { currentPassword: current, newPassword: next },
      });
      setCurrent("");
      setNext("");
      onChanged(res.sessions);
      toast.success("Password changed", {
        description:
          res.signedOut > 0
            ? `Signed out of ${res.signedOut} other ${res.signedOut === 1 ? "device" : "devices"}. You're still signed in here.`
            : "You're still signed in here.",
      });
    } catch (err) {
      const msg = errorText(err);
      setErrors(/current password/i.test(msg) ? { current: msg } : { form: msg });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        {/* lets password managers file the new password under the right account */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <p className="text-small text-fg-muted">
          Signed in as <span className="font-medium break-all text-fg">{email}</span>
        </p>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Current password" htmlFor="account-current-password" error={errors.current}>
            <PasswordInput
              id="account-current-password"
              name="current-password"
              autoComplete="current-password"
              value={current}
              maxLength={200}
              aria-invalid={errors.current ? true : undefined}
              onChange={(e) => {
                setCurrent(e.target.value);
                if (errors.current || errors.form) setErrors((x) => ({ ...x, current: undefined, form: undefined }));
              }}
            />
          </Field>
          <Field
            label="New password"
            htmlFor="account-new-password"
            hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
            error={errors.next}
          >
            <PasswordInput
              id="account-new-password"
              name="new-password"
              autoComplete="new-password"
              value={next}
              maxLength={200}
              aria-invalid={errors.next ? true : undefined}
              onChange={(e) => {
                setNext(e.target.value);
                if (errors.next || errors.form) setErrors((x) => ({ ...x, next: undefined, form: undefined }));
              }}
            />
          </Field>
        </div>
        {errors.form && <FormError>{errors.form}</FormError>}
        <div className="flex justify-end">
          <Button type="submit" loading={saving} className="w-full sm:w-auto">
            Change password
          </Button>
        </div>
      </form>
    </Card>
  );
}
