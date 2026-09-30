"use client";
import * as React from "react";
import type { ReplayItem, ReplayMoment, ReplayTurn } from "@/lib/coaching";
import { cn } from "@/lib/utils";
import { INTERVIEWER_NAME, MOMENT_ICON, MOMENT_TONE, clock } from "./meta";

type Entry =
  | { key: string; t: number; type: "item"; item: ReplayItem }
  | { key: string; t: number; type: "turn"; turn: ReplayTurn }
  | { key: string; t: number; type: "moment"; moment: ReplayMoment };

const ORDER = { item: 0, turn: 1, moment: 2 } as const;

/**
 * Transcript that follows the scrubber: everything up to the playhead is solid, the rest is dimmed, and the
 * latest line scrolls into view. Question dividers and annotated moments sit inline. Click a line to jump.
 */
export function ReplayTranscript({
  items,
  turns,
  moments,
  t,
  playing,
  onSeek,
}: {
  items: ReplayItem[];
  turns: ReplayTurn[];
  moments: ReplayMoment[];
  t: number;
  playing: boolean;
  onSeek: (t: number) => void;
}) {
  const entries = React.useMemo<Entry[]>(
    () =>
      [
        ...items.map((item) => ({ key: `i:${item.id}`, t: item.startMs, type: "item" as const, item })),
        ...turns.map((turn) => ({ key: `t:${turn.id}`, t: turn.t, type: "turn" as const, turn })),
        ...moments.map((moment) => ({ key: `m:${moment.id}`, t: moment.t, type: "moment" as const, moment })),
      ].sort((a, b) => a.t - b.t || ORDER[a.type] - ORDER[b.type]),
    [items, turns, moments],
  );

  let activeKey: string | null = null;
  for (const e of entries) if (e.t <= t && e.type === "turn") activeKey = e.key;

  const scroller = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const box = scroller.current;
    if (!box || !activeKey) return;
    const el = box.querySelector<HTMLElement>(`[data-key="${CSS.escape(activeKey)}"]`);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const top = el.offsetTop - box.clientHeight * 0.35;
    box.scrollTo({ top: Math.max(0, top), behavior: playing && !reduce ? "smooth" : "auto" });
  }, [activeKey, playing]);

  return (
    <section
      aria-label="Transcript"
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-soft"
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
        <h2 className="text-body font-semibold tracking-[-0.01em] text-fg">Transcript</h2>
        <span className="text-caption text-fg-subtle">{turns.length ? "Click a line to jump there" : "Nothing was said"}</span>
      </div>
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-3">
        <ol className="flex flex-col gap-0.5">
          {entries.map((e) => {
            const past = e.t <= t;
            if (e.type === "item") {
              return (
                <li key={e.key} data-key={e.key} className={cn("px-2 pt-3 pb-1 transition-opacity", !past && "opacity-50")}>
                  <button
                    type="button"
                    onClick={() => onSeek(e.t)}
                    className="flex w-full cursor-pointer items-center gap-2 text-left text-caption font-semibold tracking-[0.06em] text-fg-subtle uppercase hover:text-fg"
                  >
                    <span className="shrink-0">Question {e.item.seq}</span>
                    <span className="h-px flex-1 bg-line" aria-hidden />
                    <span className="max-w-[60%] truncate font-medium tracking-normal normal-case">{e.item.title}</span>
                  </button>
                </li>
              );
            }
            if (e.type === "moment") {
              const m = e.moment;
              const Icon = MOMENT_ICON[m.kind];
              return (
                <li key={e.key} data-key={e.key} className={cn("transition-opacity", !past && "opacity-50")}>
                  <button
                    type="button"
                    onClick={() => onSeek(m.t)}
                    className="flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-surface-2"
                  >
                    <span className={cn("mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-lg [&_svg]:size-3.5", MOMENT_TONE[m.tone].chip)}>
                      <Icon aria-hidden weight="bold" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-small font-medium text-fg">{m.title}</span>
                      <span className="block text-caption text-fg-muted">{m.detail}</span>
                    </span>
                  </button>
                </li>
              );
            }
            const turn = e.turn;
            const me = turn.role === "candidate";
            const active = e.key === activeKey;
            return (
              <li key={e.key} data-key={e.key}>
                <button
                  type="button"
                  onClick={() => onSeek(turn.t)}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex w-full cursor-pointer flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-[background,opacity]",
                    active ? "bg-accent-soft" : "hover:bg-surface-2",
                    !past && "opacity-45",
                  )}
                >
                  <span className="flex items-center gap-2 text-caption">
                    <span className={cn("font-semibold", me ? "text-fg" : "text-accent")}>{me ? "You" : INTERVIEWER_NAME}</span>
                    <span className="text-fg-subtle tabular-nums">{clock(turn.t)}</span>
                    {me && turn.voice && (
                      <span className="text-fg-subtle">
                        · {turn.voice.wpm} wpm{turn.voice.fillers > 0 ? ` · ${turn.voice.fillers} filler${turn.voice.fillers === 1 ? "" : "s"}` : ""}
                      </span>
                    )}
                  </span>
                  <span className="text-body text-pretty text-fg">{turn.text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
