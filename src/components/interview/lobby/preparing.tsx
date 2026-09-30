"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { ProgressBar } from "@/components/ui/misc";
import { ApiError, api } from "@/lib/api";
import type { CreateInterviewRequest } from "@/lib/types";
import { cn } from "@/lib/utils";
import { VoiceOrb } from "../voice-orb";

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.status >= 500 ? "Something went wrong on our side. Please try again." : err.message;
  return "We couldn't reach ProctorMind. Check your connection and try again.";
}

/**
 * Creates a session and opens the room, showing a full-screen "preparing" state meanwhile (creating one can
 * take several seconds, occasionally about a minute). Used by the setup page and the dashboard's quick practice.
 */
export function useStartSession() {
  const router = useRouter();
  const [starting, setStarting] = React.useState<CreateInterviewRequest["mode"] | null>(null);
  const busy = React.useRef(false);

  const start = React.useCallback(
    async (body: CreateInterviewRequest, opts: { camera?: boolean; beforeNavigate?: () => void } = {}) => {
      if (busy.current) return;
      busy.current = true;
      setStarting(body.mode);
      try {
        const { id } = await api<{ id: string }>("/api/interviews", { body });
        opts.beforeNavigate?.();
        router.push(`/interview/${id}${opts.camera ? "?camera=1" : ""}`);
      } catch (err) {
        busy.current = false;
        setStarting(null);
        toast.error(body.mode === "practice" ? "Couldn't start practice" : "Couldn't start the interview", {
          description: errorText(err),
        });
      }
    },
    [router],
  );

  const overlay = (
    <AnimatePresence>{starting && <PreparingSession key="preparing" practice={starting === "practice"} />}</AnimatePresence>
  );
  return { start, starting: starting !== null, overlay } as const;
}

/** Full-screen state while `POST /api/interviews` runs. */
export function PreparingSession({ practice }: { practice: boolean }) {
  const [elapsed, setElapsed] = React.useState(0);
  React.useEffect(() => {
    const started = Date.now();
    const t = window.setInterval(() => setElapsed((Date.now() - started) / 1000), 250);
    return () => window.clearInterval(t);
  }, []);
  // asymptotic: moves quickly at first, never claims to be done
  const progress = Math.min(0.94, 1 - Math.exp(-elapsed / 16));

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4 }}
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[60] grid place-items-center overflow-hidden bg-canvas p-6"
    >
      <div className="pointer-events-none absolute inset-0 opacity-[0.2] dark:opacity-[0.16]" aria-hidden>
        <div className="mesh" />
      </div>
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.2, 0.7, 0.2, 1] }}
        className="relative flex w-full max-w-md flex-col items-center text-center"
      >
        <VoiceOrb state="thinking" className="size-[176px]" seed={11} />
        <h2 className="mt-8 text-title font-semibold tracking-[-0.03em] text-balance">
          <span className="text-gradient">{practice ? "Setting up your practice" : "Preparing your interview"}</span>
        </h2>
        <p className="mt-2 text-body text-fg-muted">
          {practice ? "Picking questions for your level and topics." : "Picking questions for your role and resume."}
        </p>
        <ProgressBar value={progress} tone="brand" className="mt-6 h-1 w-full max-w-[240px]" />
        <p
          className={cn(
            "mt-5 text-small text-fg-subtle transition-opacity duration-700",
            elapsed > 10 ? "opacity-100" : "opacity-0",
          )}
        >
          This can take up to a minute. Keep this tab open.
        </p>
      </motion.div>
    </motion.div>
  );
}
