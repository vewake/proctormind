"use client";
import * as React from "react";
import {
  Fire,
  FlagCheckered,
  Maximize,
  Minimize,
  Moon,
  MoreHorizontal,
  PhoneOff,
  SkipForward,
  Sun,
  Timer,
} from "@/components/icons";
import { INTERVIEW_MODES } from "@/lib/types";
import { rolePreset } from "@/lib/roles";
import {
  Button,
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
  LogoMark,
  Tooltip,
} from "@/components/ui";
import { toggleTheme, useIsDark } from "@/components/ui/use-theme";
import { cn, formatClock } from "@/lib/utils";
import type { SessionController } from "./session-controller";
import { useSession } from "./use-interview-session";
import { useVideoStream, type ProctorState } from "./use-proctoring";
import { INTERVIEWER_NAME, KIND_META } from "./meta";
import { isPracticeSession, SkipQuestionDialog, useCanSkip } from "./item-common";
import { ConfirmSheet } from "./confirm-sheet";
import { PracticeSettingsButton } from "./practice-settings";

/** Countdown for timed sessions, stopwatch for untimed practice. Both are measured from the effective start. */
export interface RoomClock {
  timed: boolean;
  /** seconds left (timed; null until the clock is known) */
  remaining: number | null;
  /** seconds since the start (untimed; null until known) */
  elapsed: number | null;
}

function Progress({ ctl }: { ctl: SessionController }) {
  const items = useSession(ctl, (s) => s.items);
  const totalItems = useSession(ctl, (s) => s.totalItems);
  const currentId = useSession(ctl, (s) => s.currentItem?.id ?? null);
  const count = Math.max(totalItems, items.length);
  const bySeq = new Map(items.map((i) => [i.seq, i]));
  const currentSeq = items.find((i) => i.id === currentId)?.seq ?? null;

  return (
    <ol className="flex items-center" aria-label="Interview progress">
      {Array.from({ length: count }, (_, idx) => {
        const seq = idx + 1;
        const it = bySeq.get(seq);
        const isCurrent = it != null && it.id === currentId;
        // an item left "active" behind the current one was skipped (the list refreshes lazily)
        const skipped =
          it != null && !isCurrent && (it.status === "skipped" || (it.status === "active" && currentSeq != null && seq < currentSeq));
        const done = it != null && it.status === "submitted" && !isCurrent;
        const doneCurrent = isCurrent && it?.status !== "active";
        const Icon = it ? KIND_META[it.kind].icon : null;
        const state = !it ? null : skipped ? "Skipped" : isCurrent ? (it.status === "active" ? "Current" : "Done") : it.status === "active" ? null : "Done";
        const tip = `Question ${seq}${it ? ` · ${KIND_META[it.kind].label}` : ""}${state ? ` · ${state}` : ""}`;
        return (
          <li key={seq} className="flex items-center">
            {idx > 0 && (
              <span
                aria-hidden
                className={cn(
                  "h-px w-2.5 transition-colors xl:w-4",
                  currentSeq != null && seq <= currentSeq ? "bg-accent/50" : "bg-line-strong",
                )}
              />
            )}
            <Tooltip content={tip} side="bottom">
              <span
                tabIndex={0}
                aria-label={`Question ${seq}${isCurrent ? ", current" : done ? ", done" : skipped ? ", skipped" : ""}`}
                aria-current={isCurrent ? "step" : undefined}
                className={cn(
                  "inline-flex size-7 items-center justify-center rounded-full text-micro font-semibold transition-all duration-300 outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  done && "bg-accent-solid text-white shadow-soft",
                  isCurrent && !doneCurrent && "bg-accent-soft text-accent ring-2 ring-accent/50",
                  doneCurrent && "bg-accent-solid text-white ring-2 ring-accent/30",
                  !it && "border border-dashed border-line-strong text-fg-subtle",
                  skipped && "bg-surface-3 text-fg-subtle",
                  it && !done && !isCurrent && !skipped && "bg-surface-2 text-fg-subtle",
                )}
              >
                {skipped ? (
                  <SkipForward weight="bold" className="size-3.5" aria-hidden />
                ) : Icon ? (
                  <Icon weight={done || doneCurrent ? "bold" : "regular"} className="size-4" aria-hidden />
                ) : (
                  seq
                )}
              </span>
            </Tooltip>
          </li>
        );
      })}
    </ol>
  );
}

/** Practice: "7 answered · 5 solved · 3 in a row" — results are fine to show while practicing. */
function PracticeStatsChip({ ctl, compact = false }: { ctl: SessionController; compact?: boolean }) {
  const stats = useSession(ctl, (s) => s.practiceStats);
  const seq = useSession(ctl, (s) => s.currentItem?.seq ?? null);
  const attempted = stats?.attempted ?? 0;
  const solved = stats?.solved ?? 0;
  const streak = stats?.streak ?? 0;
  const label = `${attempted} answered, ${solved} solved${streak >= 2 ? `, ${streak} in a row` : ""}`;

  if (compact) {
    return (
      <span className="inline-flex items-center gap-1.5 text-small font-medium text-fg-muted tabular-nums" aria-label={label}>
        {attempted === 0 ? (
          `Question ${seq ?? 1}`
        ) : (
          <>
            <span>
              <span className="font-semibold text-fg">{solved}</span>/{attempted} solved
            </span>
            {streak >= 2 && (
              <span className="inline-flex items-center gap-0.5 text-orange-fg">
                <Fire weight="fill" className="size-3.5" aria-hidden />
                {streak}
              </span>
            )}
          </>
        )}
      </span>
    );
  }
  return (
    <div
      role="status"
      aria-label={label}
      className="inline-flex h-8 items-center gap-2.5 rounded-full border border-line bg-surface-2/60 px-3.5 text-small text-fg-muted tabular-nums"
    >
      <span>
        <span className="font-semibold text-fg">{attempted}</span> answered
      </span>
      <span aria-hidden className="h-3.5 w-px bg-line-strong" />
      <span>
        <span className="font-semibold text-fg">{solved}</span> solved
      </span>
      {streak >= 2 && (
        <>
          <span aria-hidden className="h-3.5 w-px bg-line-strong" />
          <span className="inline-flex items-center gap-1 font-medium text-orange-fg">
            <Fire weight="fill" className="size-3.5" aria-hidden />
            {streak} in a row
          </span>
        </>
      )}
    </div>
  );
}

function Countdown({ remaining }: { remaining: number | null }) {
  const tone =
    remaining == null
      ? "bg-surface-2 text-fg-muted"
      : remaining <= 60
        ? "bg-danger-soft text-danger-fg"
        : remaining <= 300
          ? "bg-warning-soft text-warning-fg"
          : "bg-surface-2 text-fg";
  const mins = remaining == null ? null : Math.max(0, Math.ceil(remaining / 60));
  const label = mins == null ? "Time remaining" : `${mins} minute${mins === 1 ? "" : "s"} remaining`;
  return (
    <Tooltip content={label} side="bottom">
      <div
        role="timer"
        aria-label={label}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-mono text-small font-medium tabular-nums transition-colors duration-500",
          tone,
          remaining != null && remaining <= 60 && remaining > 0 && "animate-pulse",
        )}
      >
        <Timer className="size-4" aria-hidden />
        {remaining == null ? "--:--" : formatClock(Math.max(0, remaining))}
      </div>
    </Tooltip>
  );
}

function Stopwatch({ elapsed }: { elapsed: number | null }) {
  const mins = elapsed == null ? 0 : Math.floor(elapsed / 60);
  const label = `Practicing for ${mins} minute${mins === 1 ? "" : "s"}`;
  return (
    <Tooltip content="Time practicing — no limit" side="bottom">
      <div
        role="timer"
        aria-label={label}
        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3 font-mono text-small font-medium text-fg tabular-nums"
      >
        <Timer className="size-4 text-fg-muted" aria-hidden />
        {formatClock(Math.max(0, elapsed ?? 0))}
      </div>
    </Tooltip>
  );
}

function SelfView({ stream }: { stream: MediaStream | null }) {
  const ref = useVideoStream(stream);
  return <video ref={ref} muted playsInline aria-label="Your camera" className="size-full -scale-x-100 object-cover" />;
}

/** The candidate's own camera, shown only while it's on. */
function CameraBubble({ proctor }: { proctor: ProctorState }) {
  if (!proctor.cameraStream) return null;
  return (
    <Tooltip content="Camera on · nothing is recorded" side="bottom">
      <span
        tabIndex={0}
        aria-label="Camera on"
        className="relative hidden size-8 overflow-hidden rounded-full ring-1 ring-line outline-none focus-visible:ring-2 focus-visible:ring-accent sm:inline-block"
      >
        <SelfView stream={proctor.cameraStream} />
      </span>
    </Tooltip>
  );
}

/** Secondary room actions behind "…": skip (kept away from Run / Submit), appearance, focus mode. */
function MoreMenu({ ctl, proctor }: { ctl: SessionController; proctor: ProctorState }) {
  const dark = useIsDark();
  const canSkip = useCanSkip(ctl);
  const [skipOpen, setSkipOpen] = React.useState(false);
  return (
    <>
      <Dropdown>
        <Tooltip content="More" side="bottom">
          <DropdownTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More options">
              <MoreHorizontal weight="bold" />
            </Button>
          </DropdownTrigger>
        </Tooltip>
        <DropdownContent className="min-w-48">
          <DropdownItem disabled={!canSkip} onSelect={() => setSkipOpen(true)} className="data-[disabled]:opacity-50">
            <SkipForward />
            Skip question
          </DropdownItem>
          <DropdownSeparator />
          <DropdownItem onSelect={toggleTheme}>
            {dark ? <Sun /> : <Moon />}
            {dark ? "Light mode" : "Dark mode"}
          </DropdownItem>
          <DropdownItem onSelect={proctor.toggleFullscreen}>
            {proctor.isFullscreen ? <Minimize /> : <Maximize />}
            {proctor.isFullscreen ? "Exit full screen" : "Full screen"}
          </DropdownItem>
        </DropdownContent>
      </Dropdown>
      <SkipQuestionDialog ctl={ctl} open={skipOpen} onOpenChange={setSkipOpen} />
    </>
  );
}

export function TopBar({ ctl, clock, proctor }: { ctl: SessionController; clock: RoomClock; proctor: ProctorState }) {
  const [confirmEnd, setConfirmEnd] = React.useState(false);
  const finishing = useSession(ctl, (s) => s.finish !== null);
  const total = useSession(ctl, (s) => Math.max(s.totalItems, s.items.length));
  const currentSeq = useSession(ctl, (s) => s.currentItem?.seq ?? null);
  const practice = isPracticeSession(ctl);
  const modeLabel = INTERVIEW_MODES[ctl.initial.mode].label;
  const roleLabel = rolePreset(ctl.initial.roleId).label;

  return (
    <header className="glass relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line px-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <LogoMark className="size-6 shrink-0" />
        <span className="hidden min-w-0 truncate text-small font-semibold tracking-[-0.01em] md:inline">
          {modeLabel}
          <span className="hidden font-normal text-fg-muted xl:inline"> · {roleLabel}</span>
        </span>
      </div>

      <div className="flex min-w-0 flex-1 justify-center">
        {practice ? (
          <>
            <div className="hidden md:block">
              <PracticeStatsChip ctl={ctl} />
            </div>
            <div className="md:hidden">
              <PracticeStatsChip ctl={ctl} compact />
            </div>
          </>
        ) : (
          <>
            <div className="hidden lg:block">
              <Progress ctl={ctl} />
            </div>
            <span className="text-small font-medium text-fg-muted tabular-nums lg:hidden">
              {currentSeq ?? total} / {total}
            </span>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <CameraBubble proctor={proctor} />
        {clock.timed ? <Countdown remaining={clock.remaining} /> : <Stopwatch elapsed={clock.elapsed} />}
        {practice && <PracticeSettingsButton ctl={ctl} />}
        <MoreMenu ctl={ctl} proctor={proctor} />
        {practice ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmEnd(true)}
            disabled={finishing}
            aria-label="Finish practice"
            className="px-2.5 sm:px-3"
          >
            <FlagCheckered />
            <span className="hidden sm:inline">Finish</span>
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmEnd(true)}
            disabled={finishing}
            aria-label="End interview"
            className="border-danger/30 px-2.5 text-danger-fg hover:bg-danger-soft sm:px-3"
          >
            <PhoneOff />
            <span className="hidden sm:inline">End</span>
          </Button>
        )}
      </div>

      {practice ? (
        <ConfirmSheet
          open={confirmEnd}
          onOpenChange={setConfirmEnd}
          title="Finish practice?"
          description="You'll get a summary of what you practiced and what to try next."
          cancelLabel="Keep practicing"
          confirmLabel="Finish practice"
          confirmIcon={<FlagCheckered />}
          onConfirm={() => void ctl.finish("user")}
        />
      ) : (
        <ConfirmSheet
          open={confirmEnd}
          onOpenChange={setConfirmEnd}
          title="End the interview now?"
          description={`${INTERVIEWER_NAME} will wrap up. Questions you haven't reached won't be scored.`}
          cancelLabel="Keep going"
          confirmLabel="End interview"
          confirmIcon={<PhoneOff weight="fill" />}
          tone="danger"
          onConfirm={() => void ctl.finish("user")}
        />
      )}
    </header>
  );
}
