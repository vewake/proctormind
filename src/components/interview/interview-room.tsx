"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { FlagCheckered } from "@/components/icons";
import type { InterviewItemView, InterviewStateView } from "@/lib/types";
import { Button, Segmented } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { VoiceBridge, useInterviewSession, useSession } from "./use-interview-session";
import { useProctoring } from "./use-proctoring";
import { isTypingTarget, useMediaQuery, useNowSec } from "./hooks";
import { TopBar, type RoomClock } from "./top-bar";
import { DockPlayer, InterviewerRail } from "./interviewer-rail";
import { CodingWorkspace } from "./coding/coding-workspace";
import { McqView } from "./mcq-view";
import { ConceptualView } from "./conceptual-view";
import { BeginOverlay, FinishOverlay, PreparingNext } from "./overlays";
import { ConfirmBanner } from "./confirm-banner";
import { RoomBusProvider } from "./room-bus";
import { INTERVIEWER_NAME } from "./meta";

type MobileTab = "problem" | "code" | "interviewer";

function ItemStage({
  ctl,
  item,
  mobilePane,
}: {
  ctl: SessionController;
  item: InterviewItemView | null;
  mobilePane: "problem" | "code";
}) {
  if (!item) return <AllDone ctl={ctl} />;
  const content = item.content;
  if (content.kind === "coding") {
    return <CodingWorkspace ctl={ctl} item={item} content={content} mobilePane={mobilePane} />;
  }
  if (content.kind === "mcq") return <McqView ctl={ctl} item={item} content={content} />;
  return <ConceptualView ctl={ctl} item={item} content={content} />;
}

function AllDone({ ctl }: { ctl: SessionController }) {
  const finishing = useSession(ctl, (s) => s.finish !== null);
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <FlagCheckered weight="duotone" className="size-6" />
        </span>
        <h2 className="mt-4 text-title-sm font-semibold tracking-[-0.02em]">That&apos;s every question</h2>
        <Button className="mt-5" onClick={() => void ctl.finish("done")} disabled={finishing}>
          Finish interview
        </Button>
      </div>
    </div>
  );
}

/**
 * Countdown (timed) or stopwatch (untimed practice), both from the session's effective start. A fresh session's
 * clock starts at Begin: until the server confirms the new start, it counts from the click.
 */
function useRoomClock(ctl: SessionController, beganAt: number | null): RoomClock {
  const timed = useSession(ctl, (s) => s.timed);
  const startedAt = useSession(ctl, (s) => s.startedAt);
  const nowSec = useNowSec();
  const serverMoved = startedAt !== ctl.initial.startedAt;
  const startMs = ctl.resumed || serverMoved ? Date.parse(startedAt) : beganAt;
  const durationSec = ctl.initial.durationMin * 60;

  if (timed) {
    const remaining =
      startMs == null || !Number.isFinite(startMs) ? durationSec : nowSec == null ? null : Math.round(startMs / 1000 + durationSec - nowSec);
    return { timed, remaining, elapsed: null };
  }
  const elapsed = startMs == null || !Number.isFinite(startMs) ? 0 : nowSec == null ? null : Math.max(0, Math.round(nowSec - startMs / 1000));
  return { timed, remaining: null, elapsed };
}

export function InterviewRoom({
  initialState,
  cameraRequested,
}: {
  initialState: InterviewStateView;
  cameraRequested: boolean;
}) {
  const ctl = useInterviewSession(initialState);
  const currentItem = useSession(ctl, (s) => s.currentItem);
  const begun = useSession(ctl, (s) => s.begun);
  const finish = useSession(ctl, (s) => s.finish);
  const advancing = useSession(ctl, (s) => s.advancing);
  const isDesktop = useMediaQuery("(min-width: 1024px)", true);
  const [mobileTab, setMobileTab] = React.useState<MobileTab>("problem");
  const [beganAt, setBeganAt] = React.useState<number | null>(null);

  const proctor = useProctoring(ctl, {
    cameraRequested,
    active: begun && !finish,
    stopped: finish !== null,
  });

  // ── timed: time_warning once at ≤ 5 min, finish at 0 (the controller lets them finish their sentence). Untimed: never. ──
  const clock = useRoomClock(ctl, beganAt);
  const remaining = clock.remaining;
  React.useEffect(() => {
    if (!clock.timed || remaining == null || !begun || finish) return;
    if (remaining <= 0) void ctl.finish("time");
    else if (remaining <= 300) ctl.timeWarning(remaining);
  }, [clock.timed, remaining, begun, finish, ctl]);

  // ── M toggles the mic (outside text fields) ──
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.key !== "m" && e.key !== "M") return;
      if (isTypingTarget(e.target)) return;
      if (e.target instanceof HTMLElement && e.target.closest("[role=dialog]")) return;
      e.preventDefault();
      ctl.toggleMute();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctl]);

  // ── don't lose a live session to an accidental close ──
  React.useEffect(() => {
    if (!begun || finish) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [begun, finish]);

  const onBegin = () => {
    setBeganAt(Date.now());
    void ctl.begin();
    if (cameraRequested) void proctor.startCamera();
  };

  const isCoding = currentItem?.kind === "coding";
  const tab: MobileTab = !isCoding && mobileTab === "problem" ? "code" : mobileTab;
  const tabOptions: { value: MobileTab; label: string }[] = isCoding
    ? [
        { value: "problem", label: "Problem" },
        { value: "code", label: "Code" },
        { value: "interviewer", label: INTERVIEWER_NAME },
      ]
    : [
        { value: "code", label: "Question" },
        { value: "interviewer", label: INTERVIEWER_NAME },
      ];
  const railVisible = isDesktop || tab === "interviewer";
  const expired = clock.timed && ctl.resumed && remaining != null && remaining <= 0;

  return (
    <RoomBusProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-canvas text-fg">
        <VoiceBridge ctl={ctl} deepgram={initialState.capabilities.deepgram} />
        <TopBar ctl={ctl} clock={clock} proctor={proctor} />

        <div className="flex h-12 shrink-0 items-center justify-center border-b border-line bg-surface px-3 lg:hidden">
          <Segmented size="sm" semantics="tabs" aria-label="View" value={tab} onChange={setMobileTab} options={tabOptions} />
        </div>

        <div className="flex min-h-0 flex-1">
          <main
            aria-label="Question"
            className={cn("relative min-w-0 flex-1 lg:block", tab === "interviewer" ? "hidden" : "block")}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentItem?.id ?? "none"}
                className="absolute inset-0"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.38, ease: [0.2, 0.7, 0.2, 1] }}
              >
                <ItemStage ctl={ctl} item={currentItem} mobilePane={tab === "problem" ? "problem" : "code"} />
              </motion.div>
            </AnimatePresence>
            <AnimatePresence>{advancing && !finish && <PreparingNext key="preparing" />}</AnimatePresence>
            {/* phones: Mira's confirm question floats above the dock while her panel is out of view */}
            {!railVisible && (
              <div className="pointer-events-none absolute inset-x-3 bottom-3 z-30 flex justify-center">
                <div className="pointer-events-auto relative w-full max-w-md empty:hidden">
                  <ConfirmBanner ctl={ctl} className="shadow-float" />
                </div>
              </div>
            )}
          </main>

          <InterviewerRail
            ctl={ctl}
            showOrb={begun && !finish && railVisible}
            className={cn(
              "border-line lg:flex lg:w-[340px] lg:shrink-0 lg:border-l xl:w-[360px]",
              tab === "interviewer" ? "flex w-full" : "hidden",
            )}
          />
        </div>

        {!isDesktop && tab !== "interviewer" && !finish && (
          <DockPlayer ctl={ctl} onOpen={() => setMobileTab("interviewer")} showOrb={begun} className="lg:hidden" />
        )}

        <AnimatePresence>
          {!begun && !finish && <BeginOverlay key="begin" ctl={ctl} expired={expired} onBegin={onBegin} />}
        </AnimatePresence>
        {finish && <FinishOverlay ctl={ctl} />}
      </div>
    </RoomBusProvider>
  );
}
