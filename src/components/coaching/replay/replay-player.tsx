"use client";
import * as React from "react";
import { Pause, Play, RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import type { ReplayFrame, ReplayView } from "@/lib/coaching";
import { cn } from "@/lib/utils";
import { MARKER_ICON, MARKER_TONE, MOMENT_ICON, MOMENT_TONE, clock } from "./meta";
import { ReplayItemPanel } from "./replay-code";
import { ReplayTranscript } from "./replay-transcript";

const SPEEDS = ["1", "4", "16"] as const;
type Speed = (typeof SPEEDS)[number];

/**
 * Session replay: a scrubber over the whole session (questions as segments, runs/submits and annotated
 * moments as markers), the code as it was at the playhead, and the transcript following along.
 * Space plays/pauses; ←/→ step 5 s (Shift: 30 s) when nothing else has focus.
 */
export function ReplayPlayer({ data }: { data: ReplayView }) {
  const duration = data.durationMs;
  const [t, setT] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<Speed>("4");
  const tRef = React.useRef(0);
  React.useLayoutEffect(() => {
    tRef.current = t;
  }, [t]);

  const seek = React.useCallback(
    (to: number) => {
      const v = Math.min(duration, Math.max(0, to));
      tRef.current = v;
      setT(v);
    },
    [duration],
  );

  const toggle = React.useCallback(() => {
    if (!playing && tRef.current >= duration - 50) seek(0);
    setPlaying(!playing);
  }, [playing, duration, seek]);

  // playback clock
  React.useEffect(() => {
    if (!playing) return;
    const rate = Number(speed);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = Math.min(duration, tRef.current + (now - last) * rate);
      last = now;
      tRef.current = next;
      setT(next);
      if (next >= duration) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  // keyboard: space / arrows when focus isn't in a control
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && el !== document.body && el.closest("button, a, input, textarea, select, [contenteditable], [role=tab], [role=radio]")) return;
      if (e.key === " ") {
        e.preventDefault();
        toggle();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const step = (e.shiftKey ? 30_000 : 5_000) * (e.key === "ArrowLeft" ? -1 : 1);
        seek(tRef.current + step);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, seek]);

  const framesByItem = React.useMemo(() => {
    const m = new Map<string, ReplayFrame[]>();
    for (const f of data.frames) {
      const list = m.get(f.itemId) ?? [];
      list.push(f);
      m.set(f.itemId, list);
    }
    return m;
  }, [data.frames]);

  let item = data.items[0] ?? null;
  for (const it of data.items) if (it.startMs <= t) item = it;
  const pct = (x: number) => `${(Math.min(duration, Math.max(0, x)) / duration) * 100}%`;
  const atEnd = t >= duration - 50;

  return (
    <div className="flex flex-col gap-4">
      {/* transport */}
      <div className="glass sticky top-16 z-30 -mx-4 border-y border-line px-4 py-3 sm:mx-0 sm:rounded-2xl sm:border sm:px-5 sm:shadow-soft">
        <div className="flex items-center gap-3">
          <Button
            size="icon"
            className="bg-accent-solid hover:bg-accent-solid-hover"
            onClick={toggle}
            aria-label={playing ? "Pause" : atEnd ? "Replay from the start" : "Play"}
          >
            {playing ? <Pause weight="fill" /> : atEnd ? <RotateCcw /> : <Play weight="fill" />}
          </Button>
          <div className="min-w-0 flex-1">
            <Timeline data={data} t={t} onSeek={seek} pct={pct} />
          </div>
          <span className="hidden shrink-0 text-small text-fg-muted tabular-nums sm:inline">
            <span className="text-fg">{clock(t)}</span> / {clock(duration)}
          </span>
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-3 sm:pl-[52px]">
          <span className="text-small text-fg-muted tabular-nums sm:hidden">
            <span className="text-fg">{clock(t)}</span> / {clock(duration)}
          </span>
          <span className="hidden truncate text-small text-fg-muted sm:block">
            {item ? (
              <>
                <span className="text-fg">Question {item.seq}</span> · {item.title}
              </>
            ) : (
              "—"
            )}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden text-caption text-fg-subtle sm:inline">Speed</span>
            <Segmented<Speed>
              size="sm"
              value={speed}
              onChange={setSpeed}
              options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))}
            />
          </div>
        </div>
      </div>

      {/* key moments */}
      {data.moments.length > 0 && (
        <section aria-label="Key moments" className="-mx-4 sm:mx-0">
          <div className="flex gap-2 overflow-x-auto px-4 pb-1 sm:flex-wrap sm:overflow-visible sm:px-0">
            {data.moments.map((m) => {
              const Icon = MOMENT_ICON[m.kind];
              const passed = m.t <= t;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => seek(m.t)}
                  title={m.detail}
                  className={cn(
                    "flex shrink-0 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface py-1 pr-3 pl-1 text-small shadow-soft transition-colors hover:border-line-strong",
                    !passed && "text-fg-muted",
                  )}
                >
                  <span className={cn("inline-flex size-6 items-center justify-center rounded-full [&_svg]:size-3.5", MOMENT_TONE[m.tone].chip)}>
                    <Icon aria-hidden weight="bold" />
                  </span>
                  <span className="font-medium text-fg">{m.title}</span>
                  <span className="text-caption text-fg-subtle tabular-nums">{clock(m.t)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* code + transcript */}
      <div className="grid gap-4 lg:h-[min(640px,calc(100dvh-15rem))] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="h-[min(520px,70dvh)] min-h-0 lg:h-auto">
          <ReplayItemPanel
            item={item}
            frames={item ? (framesByItem.get(item.id) ?? []) : []}
            t={t}
            showResults={data.showResults}
            onSeek={seek}
          />
        </div>
        <div className="h-[min(560px,75dvh)] min-h-0 lg:h-auto">
          <ReplayTranscript items={data.items} turns={data.turns} moments={data.moments} t={t} playing={playing} onSeek={seek} />
        </div>
      </div>

      {!data.hasSnapshots && data.frames.some((f) => f.source !== "start") && (
        <p className="text-caption text-fg-subtle">
          This session was recorded before step-by-step code history, so the code updates only when you ran or submitted it.
        </p>
      )}
    </div>
  );
}

/** Scrubber: question segments, markers above, a native range input for keyboard + screen readers. */
function Timeline({
  data,
  t,
  onSeek,
  pct,
}: {
  data: ReplayView;
  t: number;
  onSeek: (t: number) => void;
  pct: (x: number) => string;
}) {
  const duration = data.durationMs;
  return (
    <div className="relative pt-5">
      {/* markers lane */}
      <div className="absolute inset-x-0 top-0 h-4">
        {data.markers.map((mk) => {
          const Icon = MARKER_ICON[mk.kind];
          return (
            <button
              key={mk.id}
              type="button"
              onClick={() => onSeek(mk.t)}
              aria-label={`${mk.label} at ${clock(mk.t)}`}
              title={`${mk.label} · ${clock(mk.t)}`}
              className="group absolute top-0 flex size-4 -translate-x-1/2 cursor-pointer items-center justify-center"
              style={{ left: pct(mk.t) }}
            >
              {mk.kind === "submit" ? (
                <Icon aria-hidden weight="fill" className={cn("size-3", mk.tone === "success" ? "text-success" : mk.tone === "danger" ? "text-danger" : "text-fg-subtle")} />
              ) : (
                <span aria-hidden className={cn("size-2 rounded-full ring-2 ring-surface transition-transform group-hover:scale-125", MARKER_TONE[mk.tone])} />
              )}
            </button>
          );
        })}
        {data.moments.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onSeek(m.t)}
            aria-label={`${m.title} at ${clock(m.t)}`}
            title={`${m.title} · ${clock(m.t)}`}
            className="group absolute top-0 flex size-4 -translate-x-1/2 cursor-pointer items-center justify-center"
            style={{ left: pct(m.t) }}
          >
            <span aria-hidden className={cn("size-2 rotate-45 rounded-[2px] ring-2 ring-surface transition-transform group-hover:scale-125", MOMENT_TONE[m.tone].dot)} />
          </button>
        ))}
      </div>
      {/* track */}
      <div className="relative h-6">
        <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-surface-3">
          {data.items.map((it, i) => (
            <div
              key={it.id}
              aria-hidden
              className={cn("absolute inset-y-0 border-l border-canvas/80", i % 2 ? "bg-fg/[0.06]" : "bg-transparent")}
              style={{ left: pct(it.startMs), width: pct(it.endMs - it.startMs) }}
            />
          ))}
          <div aria-hidden className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: pct(t) }} />
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-surface shadow-soft"
          style={{ left: pct(t) }}
        />
        <input
          type="range"
          min={0}
          max={duration}
          step={1000}
          value={Math.round(t)}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Position in the session"
          aria-valuetext={`${clock(t)} of ${clock(duration)}`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </div>
  );
}
