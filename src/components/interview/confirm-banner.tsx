"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { FlagCheckered, PaperPlaneRight, PhoneOff, SkipForward } from "@/components/icons";
import { Button, Spinner } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { useSession } from "./use-interview-session";
import { useCodingBridge } from "./room-bus";
import { isPracticeSession } from "./item-common";
import { INTERVIEWER_NAME } from "./meta";

/** A thin bar that drains from now until `deadline` (epoch ms). Web Animations — no per-frame React work. */
function DrainBar({ deadline, total, className }: { deadline: number; total?: number; className?: string }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const left = Math.max(0, deadline - Date.now());
    const from = total ? Math.min(1, left / total) : 1;
    const anim = el.animate([{ transform: `scaleX(${from})` }, { transform: "scaleX(0)" }], {
      duration: left,
      easing: "linear",
      fill: "forwards",
    });
    return () => anim.cancel();
  }, [deadline, total]);
  return (
    <span aria-hidden className={cn("block h-0.5 w-full overflow-hidden bg-surface-3", className)}>
      <span ref={ref} className="block h-full origin-left bg-accent" />
    </span>
  );
}

/**
 * Mira asked "skip this one?" / "end the interview?": answer with a button (or by voice). Focus is never moved
 * here — the candidate may be typing in the editor. Once confirmed, a compact "Skipping… Undo" state replaces
 * it for the grace period (the toast carries the same Undo, so this one stays quiet).
 */
export function ConfirmBanner({ ctl, className }: { ctl: SessionController; className?: string }) {
  const offer = useSession(ctl, (s) => s.pendingConfirm);
  const commit = useSession(ctl, (s) => s.pendingCommit);
  const itemId = useSession(ctl, (s) => s.currentItem?.id ?? null);
  const coding = useCodingBridge(itemId);
  const practice = isPracticeSession(ctl);
  const titleId = React.useId();
  const [busy, setBusy] = React.useState(false);

  const skip = offer?.action === "skip";
  const offerTitle = skip ? "Skip this question?" : practice ? "Finish practice?" : "End the interview?";
  const offerDetail = skip
    ? practice
      ? "You'll get a new one."
      : "It counts as unanswered."
    : practice
      ? "You'll get a summary of this session."
      : `${INTERVIEWER_NAME} will wrap up and write your report.`;
  const canSubmitInstead = skip && coding?.edited === true;

  const submitInstead = async () => {
    if (!coding || busy) return;
    setBusy(true);
    try {
      await ctl.dismissPending();
      await coding.submitAndNext();
    } finally {
      setBusy(false);
    }
  };

  const commitLabel =
    commit?.action === "skip" ? "Skipping this question…" : practice ? "Finishing practice…" : "Ending the interview…";

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {offer ? (
        <motion.section
          key={`offer-${offer.id}`}
          initial={{ opacity: 0, y: 8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.98 }}
          transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
          aria-labelledby={titleId}
          aria-live="polite"
          className={cn("w-full overflow-hidden rounded-2xl border border-line bg-surface text-left shadow-lift", className)}
        >
          <div className="px-4 pt-3.5 pb-3.5">
            <h2 id={titleId} className="text-body font-semibold tracking-[-0.01em]">
              {offerTitle}
            </h2>
            <p className="mt-0.5 text-small text-fg-muted">{offerDetail} Say yes, or tap below.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {skip ? (
                <Button size="sm" onClick={() => void ctl.confirmPending()} disabled={busy}>
                  <SkipForward />
                  Skip
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant={practice ? "primary" : "danger"}
                  onClick={() => void ctl.confirmPending()}
                  disabled={busy}
                >
                  {practice ? <FlagCheckered /> : <PhoneOff />}
                  {practice ? "Finish" : "End"}
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => void ctl.dismissPending()} disabled={busy}>
                {skip ? "Keep working" : "Keep going"}
              </Button>
              {canSubmitInstead && (
                <Button size="sm" variant="outline" onClick={() => void submitInstead()} loading={busy}>
                  {!busy && <PaperPlaneRight weight="fill" />}
                  Submit &amp; move on
                </Button>
              )}
            </div>
          </div>
          <DrainBar deadline={offer.expiresAt} total={Math.max(4_000, offer.ttlMs || 15_000)} />
        </motion.section>
      ) : commit ? (
        <motion.div
          key={`commit-${commit.action}-${commit.deadline}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={{ duration: 0.2 }}
          className={cn("w-full overflow-hidden rounded-2xl border border-line bg-surface text-left shadow-soft", className)}
        >
          <div className="flex items-center gap-2.5 py-2 pr-2 pl-3.5">
            <Spinner className="size-4 text-fg-subtle" />
            <p className="min-w-0 flex-1 truncate text-small font-medium">{commitLabel}</p>
            <Button size="sm" variant="secondary" onClick={() => void ctl.undoPending()}>
              Undo
            </Button>
          </div>
          <DrainBar deadline={commit.deadline} />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/** Whether the banner has anything to show (so hosts can reserve / skip their wrapper). */
export function useConfirmBannerVisible(ctl: SessionController): boolean {
  return useSession(ctl, (s) => s.pendingConfirm !== null || s.pendingCommit !== null);
}
