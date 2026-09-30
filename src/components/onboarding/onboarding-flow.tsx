"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { LogOut, X } from "@/components/icons";
import { toast } from "sonner";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cleanForSave } from "@/components/profile/resume-editor";
import { roleBody } from "@/components/profile/role-picker";
import { ApiError, api } from "@/lib/api";
import type { ProfileView, ResumeProfile } from "@/lib/types";
import { firstName as getFirstName } from "@/lib/utils";
import { StepAbout, type Prefs } from "./step-about";
import { StepReady } from "./step-ready";
import { StepResume } from "./step-resume";
import { StepReview } from "./step-review";
import { STEPS, Stepper, type StepId } from "./step-shell";

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.status >= 500 ? "Something went wrong on our side. Please try again." : err.message;
  return "We couldn't reach ProctorMind. Check your connection and try again.";
}

const EASE = [0.22, 1, 0.36, 1] as const;

const prefsBody = (p: Prefs) => ({
  ...roleBody(p.role),
  experienceLevel: p.experienceLevel,
  preferredLanguage: p.preferredLanguage,
});

/** The step to open on load (`?step=` in the URL); steps that need data we don't have fall back. */
function startStep(requested: StepId | null, profile: ProfileView): number {
  const i = STEPS.findIndex((s) => s.id === requested);
  if (i < 0) return 0;
  if (STEPS[i].id === "review" && !profile.resume) return STEPS.findIndex((s) => s.id === "resume");
  return i;
}

export function OnboardingFlow({
  user,
  initialProfile,
  aiParsing,
  initialStep = null,
}: {
  user: { name: string; onboarded: boolean };
  initialProfile: ProfileView;
  aiParsing: boolean;
  /** from `?step=` — reloading keeps you on the same step */
  initialStep?: StepId | null;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const firstName = getFirstName(user.name);

  const [step, setStep] = React.useState(() => startStep(initialStep, initialProfile));
  const [maxReached, setMaxReached] = React.useState(step);
  const [direction, setDirection] = React.useState(1);
  const [profile, setProfile] = React.useState(initialProfile);
  const [prefs, setPrefs] = React.useState<Prefs>({
    role: { roleId: initialProfile.roleId, targetRole: initialProfile.targetRole },
    experienceLevel: initialProfile.experienceLevel,
    preferredLanguage: initialProfile.preferredLanguage,
  });
  const [draft, setDraft] = React.useState<ResumeProfile | null>(initialProfile.resume);
  const [saving, setSaving] = React.useState(false);
  const [finish, setFinish] = React.useState<{ status: "saving" | "saved" | "error"; error: string | null }>({
    status: "saving",
    error: null,
  });

  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const mounted = React.useRef(false);

  const stepRef = React.useRef(step);
  const go = React.useCallback((to: number) => {
    setDirection(to >= stepRef.current ? 1 : -1);
    stepRef.current = to;
    setStep(to);
    setMaxReached((m) => Math.max(m, to));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  // keep the step in the URL so a reload lands on the same step (replace: Back still leaves the flow)
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("step") === STEPS[step].id) return;
    url.searchParams.set("step", STEPS[step].id);
    window.history.replaceState(window.history.state, "", url);
  }, [step]);


  // move focus to the new step's heading so keyboard and screen-reader users land in the right place
  React.useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const id = window.setTimeout(() => headingRef.current?.focus({ preventScroll: true }), 380);
    return () => window.clearTimeout(id);
  }, [step]);

  const put = (body: Record<string, unknown>) => api<{ profile: ProfileView }>("/api/profile", { method: "PUT", body });

  const saveAbout = async () => {
    setSaving(true);
    try {
      const { profile: next } = await put(prefsBody(prefs));
      setProfile(next);
      go(1);
    } catch (err) {
      toast.error("Couldn't save that", { description: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  const saveReview = async () => {
    if (!draft) return go(3);
    setSaving(true);
    try {
      const { profile: next } = await put({ resume: cleanForSave(draft) });
      setProfile(next);
      setDraft(next.resume);
      go(3);
    } catch (err) {
      toast.error("Couldn't save your edits", { description: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  const complete = React.useCallback(async () => {
    setFinish({ status: "saving", error: null });
    try {
      const { profile: next } = await api<{ profile: ProfileView }>("/api/profile", {
        method: "PUT",
        body: { ...prefsBody(prefs), completeOnboarding: true },
      });
      setProfile(next);
      setFinish({ status: "saved", error: null });
      router.prefetch("/interview/new");
      router.prefetch("/dashboard");
    } catch (err) {
      setFinish({ status: "error", error: errorText(err) });
    }
  }, [prefs, router]);

  // entering "Ready" completes onboarding
  const completed = React.useRef(false);
  React.useEffect(() => {
    if (step === 3 && !completed.current) {
      completed.current = true;
      void complete();
    }
  }, [step, complete]);

  const signOut = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  const wide = step === 2;
  const variants = {
    enter: (dir: number) => (reduce ? { opacity: 0 } : { opacity: 0, x: dir * 32 }),
    center: { opacity: 1, x: 0 },
    exit: (dir: number) => (reduce ? { opacity: 0 } : { opacity: 0, x: dir * -32 }),
  };

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-x-clip bg-canvas">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[460px] overflow-hidden [mask-image:linear-gradient(to_bottom,black,transparent)]"
      >
        <div className="mesh opacity-[0.18] dark:opacity-25" />
      </div>

      <header className="glass sticky top-0 z-30 border-b border-line">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Logo className="shrink-0" />
          <Stepper
            current={step}
            maxReached={maxReached}
            onSelect={(i) => i < step && step !== 3 && go(i)}
            className="mx-auto hidden md:block"
          />
          <p className="ml-auto text-small font-medium text-fg-muted tabular-nums md:hidden" aria-hidden>
            {step + 1} / {STEPS.length} · {STEPS[step].label}
          </p>
          <div className="flex shrink-0 items-center gap-1 md:ml-0">
            <ThemeToggle />
            {user.onboarded ? (
              <Link
                href="/profile"
                aria-label="Exit setup"
                className="inline-flex size-9 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <X className="size-4" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={signOut}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <LogOut className="size-4" />
              </button>
            )}
          </div>
        </div>
        <div aria-hidden className="h-0.5 w-full bg-transparent">
          <motion.div
            className="h-full bg-brand"
            initial={false}
            animate={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
            transition={{ duration: 0.5, ease: EASE }}
          />
        </div>
      </header>

      <main id="main" className="flex flex-1 justify-center px-4 pt-10 pb-16 sm:px-6 sm:pt-16">
        <div className={wide ? "w-full max-w-3xl" : "w-full max-w-xl"}>
          <AnimatePresence mode="wait" custom={direction} initial={false}>
            <motion.div
              key={step}
              custom={direction}
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.32, ease: EASE }}
            >
              {step === 0 && (
                <StepAbout
                  firstName={firstName}
                  prefs={prefs}
                  onChange={setPrefs}
                  onContinue={saveAbout}
                  saving={saving}
                  headingRef={headingRef}
                />
              )}
              {step === 1 && (
                <StepResume
                  profile={profile}
                  aiParsing={aiParsing}
                  onParsed={(p) => {
                    setProfile(p);
                    setDraft(p.resume);
                  }}
                  onReview={() => {
                    setDraft(profile.resume);
                    go(2);
                  }}
                  onSkip={() => go(3)}
                  onBack={() => go(0)}
                  headingRef={headingRef}
                />
              )}
              {step === 2 && draft && (
                <StepReview
                  profile={profile}
                  draft={draft}
                  onChange={setDraft}
                  onContinue={saveReview}
                  onBack={() => go(1)}
                  saving={saving}
                  headingRef={headingRef}
                />
              )}
              {step === 3 && (
                <StepReady
                  firstName={firstName}
                  profile={profile}
                  status={finish.status}
                  error={finish.error}
                  onRetry={complete}
                  headingRef={headingRef}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
