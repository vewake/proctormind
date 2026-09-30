"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  ChatCenteredText,
  Check,
  ChevronDown,
  Clock3,
  Info,
  Keyboard,
  Mic,
  MicOff,
  PaperPlaneRight,
  Play,
  type IconType,
} from "@/components/icons";
import { Button, Spinner, Tooltip } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { ChipIcon, LogEntry, SessionController } from "./session-controller";
import { useSession, useVoiceView } from "./use-interview-session";
import { LiveVoiceOrb, StatusIndicator, useRoomStatus, useTypingMode } from "./status";
import { ConfirmBanner, useConfirmBannerVisible } from "./confirm-banner";
import { INTERVIEWER_NAME } from "./meta";

// ───────────────────────────── captions ─────────────────────────────

/** Split into sentences at . ! ? followed by whitespace (keeps "3.5" and "O(n)." intact). */
function sentences(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    cur += ch;
    if ((ch === "." || ch === "!" || ch === "?") && (i + 1 >= text.length || /\s/.test(text[i + 1]))) {
      out.push(cur.trim());
      cur = "";
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function lastSentence(text: string): string {
  const parts = sentences(text);
  return parts[parts.length - 1] ?? "";
}

function splitCaption(text: string, maxChars: number): { done: string; partial: string } {
  const t = text.trim();
  if (!t) return { done: "", partial: "" };
  const parts = sentences(t);
  const endsClean = /[.!?]["')\]]?$/.test(t);
  const partial = endsClean ? "" : (parts.pop() ?? "");
  let done = "";
  for (let i = parts.length - 1; i >= 0; i--) {
    const next = done ? `${parts[i]} ${done}` : parts[i];
    if (next.length > maxChars && done) break;
    done = next;
    if (done.length > maxChars * 0.66) break;
  }
  return { done, partial };
}

/** What the candidate is saying right now (live words, before the turn is final). */
function InterimLine({ ctl, compact }: { ctl: SessionController; compact: boolean }) {
  const interim = useVoiceView(ctl, (v) => v.interim);
  return (
    <AnimatePresence initial={false}>
      {interim && (
        <motion.div
          key="interim"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={{ duration: 0.2 }}
          aria-hidden
          className="flex w-full max-w-[300px] flex-col items-center gap-1"
        >
          <span className="text-micro font-semibold tracking-[0.08em] text-fg uppercase">You</span>
          <p className={cn("w-full text-balance text-fg", compact ? "line-clamp-2 text-small" : "line-clamp-3 text-body")}>{interim}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Mira's live caption (large) + the candidate's words as they speak. With the transcript open the caption is
 *  the transcript's last line, so only the candidate's live words show here. */
function LiveCaptions({ ctl, compact, short }: { ctl: SessionController; compact: boolean; short: boolean }) {
  const caption = useSession(ctl, (s) => s.caption);
  const live = useSession(ctl, (s) => s.captionLive);
  const { done, partial } = splitCaption(caption, 200);

  return (
    <div className="flex w-full flex-col items-center gap-3 text-center">
      {!compact && (
        <p
          aria-live="polite"
          aria-atomic="false"
          className={cn(
            "w-full text-lead font-medium tracking-[-0.012em] text-balance transition-colors duration-300",
            // the confirm banner restates Mira's question — keep the stage from overflowing
            short ? "line-clamp-2" : "line-clamp-5 [@media(max-height:780px)]:line-clamp-4",
            live ? "text-fg" : "text-fg-muted",
          )}
        >
          {done}
          {partial && (
            <span aria-hidden className={cn(done && "ml-1", live && "text-fg/75")}>
              {partial}
            </span>
          )}
        </p>
      )}
      <InterimLine ctl={ctl} compact={compact} />
    </div>
  );
}

// ───────────────────────────── transcript ─────────────────────────────

const CHIP_ICON: Record<ChipIcon, React.ReactNode> = {
  run: <Play weight="fill" className="size-3" />,
  submit: <Check weight="bold" className="size-3" />,
  item: <ArrowRight weight="bold" className="size-3" />,
  time: <Clock3 weight="bold" className="size-3" />,
  info: <Info weight="bold" className="size-3" />,
};

const LogRow = React.memo(function LogRow({ entry }: { entry: LogEntry }) {
  if (entry.role === "system") {
    return (
      <div className="flex justify-center py-0.5">
        <span
          className={cn(
            "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-micro font-medium",
            entry.tone === "success" && "border-success/20 bg-success-soft text-success-fg",
            entry.tone === "warning" && "border-warning/20 bg-warning-soft text-warning-fg",
            entry.tone === "danger" && "border-danger/20 bg-danger-soft text-danger-fg",
            (!entry.tone || entry.tone === "neutral") && "border-line bg-surface text-fg-muted",
          )}
        >
          {CHIP_ICON[entry.icon ?? "info"]}
          <span className="truncate">{entry.text}</span>
        </span>
      </div>
    );
  }
  const mine = entry.role === "candidate";
  return (
    <div className="flex flex-col gap-0.5">
      <span className={cn("text-micro font-semibold tracking-[0.06em] uppercase", mine ? "text-fg" : "text-accent")}>
        {mine ? "You" : INTERVIEWER_NAME}
      </span>
      <p className="text-small text-fg">
        {entry.text}
        {entry.pending && (
          <span className="ml-0.5 inline-block h-3 w-[2px] translate-y-[2px] animate-pulse rounded-full bg-accent" />
        )}
        {entry.interrupted && <span className="text-fg-subtle"> —</span>}
      </p>
    </div>
  );
});

function Transcript({ ctl, onClose }: { ctl: SessionController; onClose: () => void }) {
  const log = useSession(ctl, (s) => s.log);
  const ref = React.useRef<HTMLDivElement>(null);
  const stick = React.useRef(true);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [log]);

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
      aria-label="Transcript"
      className="flex min-h-0 flex-1 flex-col border-t border-line bg-canvas/40"
    >
      <div className="flex h-10 shrink-0 items-center justify-between px-4">
        <span className="text-caption font-semibold text-fg-muted">
          Transcript <span className="font-normal text-fg-subtle">· {log.filter((e) => e.role !== "system").length}</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Hide transcript"
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-fg"
        >
          <ChevronDown className="size-4" />
        </button>
      </div>
      <div
        ref={ref}
        role="log"
        aria-label="Conversation transcript"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
        }}
        className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 pb-4"
      >
        {log.length === 0 ? (
          <p className="m-auto text-center text-caption text-fg-subtle">Nothing yet</p>
        ) : (
          log.map((e) => <LogRow key={e.key} entry={e} />)
        )}
      </div>
    </motion.section>
  );
}

// ───────────────────────────── controls ─────────────────────────────

/** Live mic level → a CSS var on the ring, from a rAF loop (no React re-render per level change). */
function useMicLevelRing(ctl: SessionController, active: boolean) {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    let raf = 0;
    let level = 0;
    const loop = () => {
      const v = Math.min(1, Math.max(0, ctl.getInputVolume() || 0));
      level += (v - level) * (v > level ? 0.4 : 0.1);
      el.style.transform = `scale(${(1 + level * 0.45).toFixed(3)})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [ctl, active]);
  return ref;
}

interface MicView {
  label: string;
  tip: string;
  live: boolean;
  onClick: (() => void) | null;
}

function useMicView(ctl: SessionController): MicView & { errored: boolean; connecting: boolean; muted: boolean; off: boolean } {
  const micState = useVoiceView(ctl, (v) => v.micState);
  const muted = useVoiceView(ctl, (v) => v.muted);
  const engine = useVoiceView(ctl, (v) => v.engine);
  const error = useVoiceView(ctl, (v) => v.error);
  const begun = useSession(ctl, (s) => s.begun);

  const unavailable = engine === "none";
  const errored = !unavailable && micState === "error";
  const connecting = begun && (micState === "requesting" || micState === "connecting");
  const live = begun && micState === "listening" && !muted;
  const base = { errored, connecting, muted: begun && muted && !errored && !unavailable, off: !begun || unavailable };

  if (unavailable) return { ...base, label: "No mic", tip: "Voice isn't supported in this browser — type instead", live, onClick: null };
  if (!begun) return { ...base, label: "Mic", tip: "Microphone", live, onClick: null };
  if (errored) {
    return { ...base, label: "Reconnect", tip: `${sentenceOf(error ?? "Microphone unavailable")}. Click to reconnect.`, live, onClick: () => void ctl.reconnectMic() };
  }
  if (connecting) return { ...base, label: "Connecting", tip: "Connecting your microphone…", live, onClick: null };
  return { ...base, label: muted ? "Unmute" : "Mute", tip: muted ? "Unmute (M)" : "Mute (M)", live, onClick: ctl.toggleMute };
}

export function MicButton({ ctl, size = "xl", showLabel = false }: { ctl: SessionController; size?: "xl" | "sm"; showLabel?: boolean }) {
  const mic = useMicView(ctl);
  const ringRef = useMicLevelRing(ctl, mic.live);
  const iconSize = size === "xl" ? "size-[22px]" : "size-5";

  const button = (
    <Tooltip content={mic.tip}>
      <button
        type="button"
        onClick={mic.onClick ?? undefined}
        disabled={!mic.onClick}
        aria-pressed={mic.errored ? undefined : mic.muted}
        aria-label={mic.errored ? "Reconnect microphone" : mic.tip}
        className={cn(
          "relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full transition-[background,color,transform,box-shadow] duration-200 active:scale-95 disabled:cursor-not-allowed",
          size === "xl" ? "size-14 shadow-lift" : "size-10",
          mic.live && "bg-fg text-canvas",
          mic.muted && "bg-danger text-white",
          (mic.off || mic.errored || mic.connecting) && "bg-surface-2 text-fg-muted shadow-none",
          mic.errored && "text-fg hover:bg-surface-3",
        )}
      >
        {mic.live && (
          <span ref={ringRef} aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-accent/35 will-change-transform" />
        )}
        <span className="relative">
          {mic.connecting ? (
            <Spinner className="size-5" />
          ) : mic.live ? (
            <Mic weight="fill" className={iconSize} />
          ) : (
            <MicOff weight={mic.muted ? "fill" : "regular"} className={iconSize} />
          )}
        </span>
        {mic.errored && (
          <span
            aria-hidden
            className={cn(
              "absolute inline-flex items-center justify-center rounded-full bg-warning font-bold text-black ring-2 ring-surface",
              size === "xl" ? "top-0 right-0 size-4 text-[10px]" : "-top-0.5 -right-0.5 size-3.5 text-[9px]",
            )}
          >
            !
          </span>
        )}
      </button>
    </Tooltip>
  );
  if (!showLabel) return button;
  return (
    <div className="flex flex-col items-center gap-1.5">
      {button}
      <span className="text-micro font-medium text-fg-muted">{mic.label}</span>
    </div>
  );
}

function ControlToggle({
  icon: Icon,
  label,
  tip,
  pressed,
  onClick,
  badge,
}: {
  icon: IconType;
  label: string;
  tip: string;
  pressed: boolean;
  onClick: () => void;
  badge?: boolean;
}) {
  return (
    <div className="flex w-16 flex-col items-center gap-1.5">
      <Tooltip content={tip}>
        <button
          type="button"
          onClick={onClick}
          aria-pressed={pressed}
          aria-label={tip}
          className={cn(
            "relative inline-flex size-10 cursor-pointer items-center justify-center rounded-full transition-colors duration-200",
            pressed ? "bg-accent-soft text-accent" : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg",
          )}
        >
          <Icon weight={pressed ? "fill" : "regular"} className="size-5" />
          {badge && !pressed && (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-accent ring-2 ring-surface" aria-hidden />
          )}
        </button>
      </Tooltip>
      <span className="text-micro font-medium text-fg-muted" aria-hidden>
        {label}
      </span>
    </div>
  );
}

/** Chat with Mira by keyboard (questions, "can you repeat that?"). Answers go in the question's own answer box. */
function MessageInput({ ctl, emphasized, autoFocus }: { ctl: SessionController; emphasized: boolean; autoFocus?: boolean }) {
  const [text, setText] = React.useState("");
  const begun = useSession(ctl, (s) => s.begun);
  const finishing = useSession(ctl, (s) => s.finish !== null);
  const send = () => {
    const t = text.trim();
    if (!t) return;
    ctl.sendTyped(t);
    setText("");
  };
  return (
    <form
      className="relative w-full"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label htmlFor="pm-message" className="sr-only">
        Message {INTERVIEWER_NAME}
      </label>
      <input
        id="pm-message"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={!begun || finishing}
        autoFocus={autoFocus}
        placeholder={`Message ${INTERVIEWER_NAME}…`}
        autoComplete="off"
        className={cn(
          "h-10 w-full rounded-full border bg-surface pr-11 pl-4 text-body text-fg outline-none placeholder:text-fg-subtle focus:border-accent focus:ring-4 focus:ring-accent-soft disabled:opacity-60",
          emphasized ? "border-accent/40" : "border-line-strong",
        )}
      />
      <button
        type="submit"
        disabled={!text.trim()}
        aria-label="Send"
        className="absolute top-1 right-1 inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-accent-solid text-accent-fg transition-[opacity,background] hover:bg-accent-solid-hover disabled:cursor-default disabled:opacity-30"
      >
        <PaperPlaneRight weight="fill" className="size-4" />
      </button>
    </form>
  );
}

/** "The microphone was disconnected." + ". Type…" → no double period. */
function sentenceOf(text: string): string {
  return text.trim().replace(/[.!?\s]+$/, "");
}

/** Mic blocked / unsupported: the room is in typing mode — say so, and offer Reconnect when it can help. */
function TypingModeNotice({ ctl }: { ctl: SessionController }) {
  const engine = useVoiceView(ctl, (v) => v.engine);
  const error = useVoiceView(ctl, (v) => v.error);
  const unsupported = engine === "none";
  return (
    <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-warning/25 bg-warning-soft py-2 pr-2 pl-3 text-warning-fg">
      <MicOff weight="bold" className="size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-small font-semibold">{unsupported ? "Voice isn't available here" : "Mic off — typing mode"}</p>
        <p className="text-caption text-pretty">
          {unsupported ? `Type your answers — ${INTERVIEWER_NAME} still talks to you.` : `${sentenceOf(error ?? "The microphone stopped")}.`}
        </p>
      </div>
      {!unsupported && (
        <Button size="sm" variant="secondary" onClick={() => void ctl.reconnectMic()} className="shrink-0">
          Reconnect
        </Button>
      )}
    </div>
  );
}

// ───────────────────────────── rail ─────────────────────────────

/**
 * The interviewer as a voice call: a calm orb, one clear status line, Mira's live caption and the candidate's
 * live words, Mira's confirm banner, then the controls. The transcript is secondary (collapsible).
 */
export function InterviewerRail({
  ctl,
  className,
  showOrb = true,
}: {
  ctl: SessionController;
  className?: string;
  /** false while the rail is hidden or covered (mobile tabs, before Begin) — only one orb on screen */
  showOrb?: boolean;
}) {
  const status = useRoomStatus(ctl);
  const typingMode = useTypingMode(ctl);
  const logCount = useSession(ctl, (s) => s.log.length);
  const bannerVisible = useConfirmBannerVisible(ctl);

  const [transcriptOpen, setTranscriptOpen] = React.useState(false);
  const [typeOpen, setTypeOpen] = React.useState(false);
  const [seenCount, setSeenCount] = React.useState(logCount);
  const unread = !transcriptOpen && logCount > seenCount;
  const compact = transcriptOpen;
  const keyboardOpen = typeOpen || typingMode;

  const toggleTranscript = () => {
    setTranscriptOpen((o) => !o);
    setSeenCount(logCount);
  };

  return (
    <aside aria-label={`${INTERVIEWER_NAME}, your interviewer`} className={cn("flex h-full min-h-0 flex-col bg-surface", className)}>
      {/* stage */}
      <section
        className={cn(
          "relative flex flex-col items-center overflow-hidden px-5 py-5",
          compact ? "shrink-0 pb-3" : "min-h-0 flex-1 justify-center",
        )}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_42%_at_50%_38%,var(--accent-soft),transparent_72%)] opacity-70"
        />
        <div
          className={cn(
            "relative flex shrink-0 justify-center transition-[height] duration-500 ease-[cubic-bezier(0.2,0.7,0.2,1)]",
            compact ? "h-[96px]" : "h-[208px] [@media(max-height:780px)]:h-[164px]",
          )}
        >
          <div
            className={cn(
              "size-[208px] origin-top transition-transform duration-500 ease-[cubic-bezier(0.2,0.7,0.2,1)]",
              compact ? "scale-[0.4615]" : "scale-100 [@media(max-height:780px)]:scale-[0.788]",
            )}
          >
            {showOrb && <LiveVoiceOrb ctl={ctl} state={status.orb} className="size-full" />}
          </div>
        </div>
        <StatusIndicator status={status} className={cn("relative", compact ? "mt-2" : "mt-6")} />
        <div className={cn("relative w-full", compact ? "mt-2" : "mt-4")}>
          <LiveCaptions ctl={ctl} compact={compact} short={bannerVisible} />
        </div>
        <div className="relative mt-4 w-full max-w-[340px] empty:hidden">
          <ConfirmBanner ctl={ctl} />
        </div>
      </section>

      <AnimatePresence initial={false}>
        {transcriptOpen && <Transcript key="transcript" ctl={ctl} onClose={toggleTranscript} />}
      </AnimatePresence>

      {/* controls */}
      <div className="shrink-0 border-t border-line px-4 pt-4 pb-4">
        {typingMode && <TypingModeNotice ctl={ctl} />}
        <div className="flex items-start justify-center gap-4">
          <ControlToggle
            icon={ChatCenteredText}
            label="Transcript"
            tip={transcriptOpen ? "Hide transcript" : "Show transcript"}
            pressed={transcriptOpen}
            onClick={toggleTranscript}
            badge={unread}
          />
          <MicButton ctl={ctl} showLabel />
          <ControlToggle
            icon={Keyboard}
            label="Type"
            tip={keyboardOpen ? "Hide keyboard" : `Message ${INTERVIEWER_NAME}`}
            pressed={keyboardOpen}
            onClick={() => setTypeOpen((o) => !o)}
          />
        </div>
        <AnimatePresence initial={false}>
          {keyboardOpen && (
            <motion.div
              key="type"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22 }}
              className="overflow-hidden"
            >
              <div className="pt-3">
                <MessageInput ctl={ctl} emphasized={typingMode} autoFocus={typeOpen && !typingMode} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
}

/**
 * Phones: a docked "now playing" bar under the workspace (status + Mira's latest line + mic). Docked, not
 * floating, so it never covers the console drawer or problem text. Tapping it opens Mira's panel.
 */
export function DockPlayer({
  ctl,
  onOpen,
  showOrb = true,
  className,
}: {
  ctl: SessionController;
  onOpen: () => void;
  showOrb?: boolean;
  className?: string;
}) {
  const status = useRoomStatus(ctl);
  const caption = useSession(ctl, (s) => s.caption);
  const line = caption ? lastSentence(caption) : "";
  return (
    <div
      className={cn(
        "glass relative z-30 flex shrink-0 items-center gap-3 border-t border-line px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        className,
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-2xl py-0.5 pr-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
        aria-label={`Open ${INTERVIEWER_NAME}'s panel. ${status.label}.`}
      >
        <span className="relative size-10 shrink-0">
          {showOrb ? (
            <LiveVoiceOrb ctl={ctl} state={status.orb} className="size-10" seed={3} />
          ) : (
            <span className="block size-10 rounded-full bg-surface-3" aria-hidden />
          )}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-small font-semibold">{status.label}</span>
          <span className="truncate text-caption text-fg-muted">{line || `Tap to open ${INTERVIEWER_NAME}'s panel`}</span>
        </span>
      </button>
      <MicButton ctl={ctl} size="sm" />
    </div>
  );
}
