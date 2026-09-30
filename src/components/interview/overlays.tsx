"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, CircleAlert, Keyboard, Mic, MicOff, RotateCcw, SkipForward } from "@/components/icons";
import { INTERVIEW_MODES } from "@/lib/types";
import { Button, Spinner } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { useSession } from "./use-interview-session";
import { useMediaQuery } from "./hooks";
import { lastSentence } from "./interviewer-rail";
import { LiveVoiceOrb, useRoomStatus } from "./status";
import { isPracticeSession } from "./item-common";
import { INTERVIEWER_NAME, MODE_META } from "./meta";

// ── browser capability probes (hydration-safe) ──
const noop = () => () => {};
function useSpeechRecognitionSupport(): boolean {
  return React.useSyncExternalStore(
    noop,
    () => "SpeechRecognition" in window || "webkitSpeechRecognition" in window,
    () => true,
  );
}

type MicPermission = "granted" | "prompt" | "denied" | "unknown";
function useMicPermission(): MicPermission {
  const [state, setState] = React.useState<MicPermission>("unknown");
  React.useEffect(() => {
    let status: PermissionStatus | null = null;
    let cancelled = false;
    const update = () => {
      if (!cancelled && status) setState(status.state as MicPermission);
    };
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((s) => {
        status = s;
        update();
        s.addEventListener("change", update);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      status?.removeEventListener("change", update);
    };
  }, []);
  return state;
}

/** One compact note with the microphone's state (wraps cleanly — rounded-xl, not a pill). */
function MicStatus({
  icon,
  text,
  tone,
}: {
  icon: React.ReactNode;
  text: string;
  tone: "neutral" | "success" | "warning";
}) {
  return (
    <p
      className={cn(
        "inline-flex max-w-full items-start gap-2 rounded-xl px-3.5 py-2 text-left text-small font-medium text-pretty [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0",
        tone === "success" && "bg-success-soft text-success-fg",
        tone === "warning" && "bg-warning-soft text-warning-fg",
        tone === "neutral" && "bg-surface-2 text-fg-muted",
      )}
    >
      {icon}
      <span className="min-w-0">{text}</span>
    </p>
  );
}

export function BeginOverlay({
  ctl,
  expired,
  onBegin,
}: {
  ctl: SessionController;
  /** a timed session whose clock already ran out */
  expired: boolean;
  onBegin: () => void;
}) {
  const starting = useSession(ctl, (s) => s.starting);
  const totalItems = useSession(ctl, (s) => s.totalItems);
  const answered = useSession(ctl, (s) => s.items.filter((i) => i.status !== "active").length);
  const attempted = useSession(ctl, (s) => s.practiceStats?.attempted ?? null);
  const srSupported = useSpeechRecognitionSupport();
  const permission = useMicPermission();
  const touch = useMediaQuery("(pointer: coarse)", false);
  const { initial } = ctl;
  const resumed = ctl.resumed;
  const practice = isPracticeSession(ctl);
  const meta = MODE_META[initial.mode];
  const voiceCapable = initial.capabilities.deepgram || srSupported;

  const mic = !voiceCapable
    ? { icon: <Keyboard />, text: "Voice isn't supported in this browser — you'll type your answers", tone: "warning" as const }
    : permission === "denied"
      ? {
          icon: <MicOff />,
          text: touch
            ? "Microphone blocked. Allow it in your browser's site settings, or type your answers."
            : "Microphone blocked. Allow it from the address bar, or type your answers.",
          tone: "warning" as const,
        }
      : permission === "granted"
        ? { icon: <Mic weight="fill" />, text: "Microphone ready", tone: "success" as const }
        : { icon: <Mic />, text: "We'll ask for your microphone", tone: "neutral" as const };

  const title = expired
    ? "Time's up"
    : resumed
      ? `Welcome back, ${initial.candidate.firstName}`
      : practice
        ? "Ready when you are"
        : `${INTERVIEWER_NAME} is ready`;
  const subtitle = expired
    ? "Your answers so far are saved."
    : resumed
      ? practice
        ? attempted
          ? `${attempted} answered so far. Pick up where you left off.`
          : "Pick up where you left off."
        : `${answered} of ${totalItems} answered. Pick up where you left off.`
      : practice
        ? `Untimed practice with ${INTERVIEWER_NAME}. Go at your own pace — hints are there when you need them.`
        : `${INTERVIEW_MODES[initial.mode].label} · ${initial.durationMin} min. ${
            meta.voiceOnly ? "Answer out loud, like a real conversation." : "Think out loud as you work."
          }`;
  const cta = expired
    ? "See your report"
    : starting
      ? "Connecting…"
      : resumed
        ? practice
          ? "Resume practice"
          : "Resume interview"
        : practice
          ? "Start practice"
          : "Begin interview";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35 } }}
      className="fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-canvas/75 p-4 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pm-begin-title"
      aria-describedby="pm-begin-desc"
    >
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ duration: 0.5, ease: [0.2, 0.7, 0.2, 1] }}
        className="relative w-full max-w-[440px] overflow-hidden rounded-[28px] border border-line bg-surface p-7 text-center shadow-float sm:p-8"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-10 h-56 bg-[radial-gradient(55%_60%_at_50%_45%,var(--accent-soft),transparent_72%)]"
        />
        <div className="relative flex flex-col items-center">
          <LiveVoiceOrb ctl={ctl} state={starting ? "thinking" : "idle"} className="size-[120px]" seed={5} />
          <h1 id="pm-begin-title" className="mt-7 text-title font-semibold tracking-[-0.03em] text-balance">
            {title}
          </h1>
          <p id="pm-begin-desc" className="mt-2 max-w-[340px] text-body text-balance text-fg-muted">
            {subtitle}
          </p>
          {!expired && (
            <div className="mt-5 flex justify-center">
              <MicStatus {...mic} />
            </div>
          )}
        </div>

        <Button
          size="lg"
          autoFocus
          className="relative mt-7 w-full"
          loading={starting}
          onClick={expired ? () => void ctl.finish("time") : onBegin}
        >
          {cta}
          {!starting && <ArrowRight />}
        </Button>
      </motion.div>
    </motion.div>
  );
}

export function FinishOverlay({ ctl }: { ctl: SessionController }) {
  const finish = useSession(ctl, (s) => s.finish);
  const caption = useSession(ctl, (s) => s.caption);
  const live = useSession(ctl, (s) => s.captionLive);
  const status = useRoomStatus(ctl);
  const practice = isPracticeSession(ctl);
  const phase = finish?.phase ?? "farewell";

  if (!finish) return null;
  const farewell = phase === "farewell";
  const doc = practice ? "summary" : "report";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.45 }}
      className="fixed inset-0 z-50 grid place-items-center overflow-hidden bg-canvas p-6"
      role="dialog"
      aria-modal="true"
      aria-live="polite"
      aria-label={farewell ? "Wrapping up" : `Preparing your ${doc}`}
    >
      <div className="pointer-events-none absolute inset-0 opacity-[0.22] dark:opacity-[0.18]" aria-hidden>
        <div className="mesh" />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-dots opacity-40 [mask-image:radial-gradient(60%_60%_at_50%_50%,black,transparent)]" aria-hidden />

      <AnimatePresence mode="wait">
        {farewell ? (
          <motion.div
            key="farewell"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
            className="relative flex max-w-xl flex-col items-center text-center"
          >
            <LiveVoiceOrb ctl={ctl} state={status.orb === "muted" ? "idle" : status.orb} className="size-[184px]" seed={9} />
            <p className="mt-8 text-caption font-semibold tracking-[0.08em] text-accent uppercase">
              {finish.reason === "time" ? "Time's up" : "Wrapping up"}
            </p>
            <p className="mt-3 min-h-[3.5rem] text-title-sm font-medium tracking-[-0.02em] text-balance">
              {live && caption ? lastSentence(caption) : `${INTERVIEWER_NAME} is saying goodbye…`}
            </p>
            <Button variant="ghost" size="sm" className="mt-6" onClick={ctl.skipFarewellNow}>
              <SkipForward />
              Skip to {doc}
            </Button>
          </motion.div>
        ) : phase === "error" ? (
          <motion.div
            key="error"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative flex max-w-md flex-col items-center rounded-3xl border border-line bg-surface p-8 text-center shadow-float"
          >
            <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-danger-soft text-danger-fg">
              <CircleAlert className="size-5" />
            </span>
            <h2 className="mt-4 text-title-sm font-semibold tracking-[-0.02em]">We couldn&apos;t finish your {doc}</h2>
            <p className="mt-2 text-body text-fg-muted">Your answers are saved, so it&apos;s safe to try again.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button variant="secondary" asChild>
                <Link href="/dashboard">Go to dashboard</Link>
              </Button>
              <Button onClick={ctl.retryFinish}>
                <RotateCcw />
                Try again
              </Button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="report"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
            className="relative flex w-full max-w-md flex-col items-center text-center"
          >
            <LiveVoiceOrb ctl={ctl} state="thinking" className="size-[140px]" seed={9} />
            <h2 className="mt-8 text-title font-semibold tracking-[-0.03em] text-balance">
              <span className="text-gradient">{practice ? "Putting together your summary" : "Generating your report"}</span>
            </h2>
            <p className="mt-2 text-body text-fg-muted">This usually takes a few seconds.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** Over the question stage while the next question loads (the rail's orb is the only orb on screen). */
export function PreparingNext() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.25 } }}
      transition={{ duration: 0.3 }}
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-20 grid place-items-center bg-canvas/85 p-6 backdrop-blur-md"
    >
      <div className="flex items-center gap-3 rounded-full border border-line bg-surface py-2.5 pr-5 pl-4 shadow-lift">
        <Spinner className="size-4 text-accent" />
        <p className="text-body font-medium tracking-[-0.01em]">Preparing your next question…</p>
      </div>
    </motion.div>
  );
}
