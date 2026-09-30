"use client";
import * as React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, Check, CircleAlert, LayoutDashboard, RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { rolePreset } from "@/lib/roles";
import { EXPERIENCE_LEVELS, LANGUAGE_LABELS, type ProfileView } from "@/lib/types";

export function StepReady({
  firstName,
  profile,
  status,
  error,
  onRetry,
  headingRef,
}: {
  firstName: string;
  profile: ProfileView;
  status: "saving" | "saved" | "error";
  error: string | null;
  onRetry: () => void;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  const reduce = useReducedMotion();
  const saved = status === "saved";
  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: "Role",
      value:
        profile.targetRole.trim().toLowerCase() === rolePreset(profile.roleId).label.toLowerCase() ? (
          profile.targetRole
        ) : (
          <span className="truncate">
            {profile.targetRole} <span className="font-normal text-fg-subtle">· {rolePreset(profile.roleId).label}</span>
          </span>
        ),
    },
    { label: "Experience", value: EXPERIENCE_LEVELS[profile.experienceLevel] },
    { label: "Coding language", value: LANGUAGE_LABELS[profile.preferredLanguage] },
    {
      label: "Resume",
      value: profile.resume ? (
        <span className="truncate">{profile.resumeFileName ?? "Added"}</span>
      ) : (
        <span className="text-fg-subtle">Not added yet</span>
      ),
    },
  ];

  return (
    <div className="text-center">
      <div className="relative mx-auto mb-8 flex size-20 items-center justify-center">
        {!reduce && (
          <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full bg-accent/25" />
        )}
        <motion.span
          initial={reduce ? false : { scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 300, damping: 18 }}
          className="relative inline-flex size-20 items-center justify-center rounded-full bg-brand text-white shadow-lift"
        >
          <Check weight="bold" className="size-9" aria-hidden />
        </motion.span>
      </div>

      <p className="text-caption font-semibold tracking-[0.08em] text-accent uppercase">Step 4 of 4</p>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mt-3 text-display-sm leading-[1.06] font-semibold tracking-[-0.035em] text-balance outline-none sm:text-display-lg"
      >
        {firstName ? `You're all set, ${firstName}.` : "You're all set."}
      </h1>
      <p className="mx-auto mt-3.5 max-w-[32rem] text-body-lg leading-relaxed text-pretty text-fg-muted">
        Start with an untimed practice, or take a timed mock interview when you feel ready.
      </p>

      <Card className="mx-auto mt-10 max-w-lg p-0 text-left">
        <dl className="divide-y divide-line">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-4 px-5 py-3.5">
              <dt className="shrink-0 text-small text-fg-muted">{r.label}</dt>
              <dd className="flex min-w-0 justify-end text-right text-body font-medium">{r.value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {status === "error" && (
        <div
          role="alert"
          className="mx-auto mt-6 flex max-w-lg items-start gap-3 rounded-2xl bg-danger-soft px-4 py-3.5 text-left text-small text-danger-fg"
        >
          <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">{error ?? "We couldn't save your setup."}</p>
          <Button size="sm" variant="secondary" onClick={onRetry}>
            <RotateCcw aria-hidden />
            Retry
          </Button>
        </div>
      )}

      <div className="mx-auto mt-10 flex max-w-lg flex-col gap-3 sm:flex-row sm:justify-center">
        {saved ? (
          <>
            <Button asChild size="lg" variant="contrast" className="w-full sm:w-auto">
              <Link href="/interview/new">
                Start your first session
                <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary" className="w-full sm:w-auto">
              <Link href="/dashboard">
                <LayoutDashboard aria-hidden />
                Go to dashboard
              </Link>
            </Button>
          </>
        ) : (
          <>
            <Button size="lg" variant="contrast" loading={status === "saving"} disabled className="w-full sm:w-auto">
              Start your first session
              <ArrowRight aria-hidden />
            </Button>
            <Button size="lg" variant="secondary" disabled className="w-full sm:w-auto">
              <LayoutDashboard aria-hidden />
              Go to dashboard
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
