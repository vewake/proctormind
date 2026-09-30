"use client";
import * as React from "react";
import { Check } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * Autosave for a note field: saves a moment after typing stops, on blur, when the page is hidden and on
 * unmount. Writes are serialised (never two in flight) and spaced ≥ 3 s apart, because they share the light
 * "profile" rate limit (a burst of 20, then one every 3 s) — so a long typing session never sees a 429.
 */

export type AutosaveState = "idle" | "dirty" | "saving" | "saved" | "error";
type Persist = (value: string, opts: { keepalive: boolean }) => Promise<void>;

const DEBOUNCE_MS = 900;
const MIN_GAP_MS = 3000;
const SAVED_VISIBLE_MS = 2500;

class Autosaver {
  latest: string;
  persisted: string;
  private lastAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private fade: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private alive = true;
  private persist: Persist = async () => {};

  constructor(
    initial: string,
    private setState: (s: AutosaveState | ((prev: AutosaveState) => AutosaveState)) => void,
  ) {
    this.latest = initial;
    this.persisted = initial;
  }

  setPersist(p: Persist) {
    this.persist = p;
  }

  change(value: string) {
    this.latest = value;
    this.setState(value === this.persisted ? "idle" : "dirty");
    this.schedule();
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.latest === this.persisted) return;
    const wait = Math.max(DEBOUNCE_MS, this.lastAt + MIN_GAP_MS - Date.now());
    this.timer = setTimeout(() => void this.flush(), wait);
  }

  async flush(keepalive = false): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    while (this.running) await this.running;
    const value = this.latest;
    if (value === this.persisted) return;
    if (this.alive) this.setState("saving");
    const run = this.persist(value, { keepalive }).then(
      () => {
        this.persisted = value;
        this.lastAt = Date.now();
        if (!this.alive) return;
        if (this.latest !== value) {
          this.setState("dirty");
          this.schedule();
          return;
        }
        this.setState("saved");
        if (this.fade) clearTimeout(this.fade);
        this.fade = setTimeout(() => this.alive && this.setState((s) => (s === "saved" ? "idle" : s)), SAVED_VISIBLE_MS);
      },
      () => {
        if (this.alive) this.setState("error");
      },
    );
    this.running = run.finally(() => {
      this.running = null;
    });
    await this.running;
  }

  revive() {
    this.alive = true;
  }

  dispose() {
    this.alive = false;
    if (this.timer) clearTimeout(this.timer);
    if (this.fade) clearTimeout(this.fade);
    this.timer = null;
    if (this.latest !== this.persisted) void this.flush(true);
  }
}

export function useAutosave(initial: string, persist: Persist) {
  const [value, setValue] = React.useState(initial);
  const [state, setState] = React.useState<AutosaveState>("idle");
  const [saver] = React.useState(() => new Autosaver(initial, setState));

  React.useEffect(() => saver.setPersist(persist), [saver, persist]);
  React.useEffect(() => {
    saver.revive();
    const onHide = () => void saver.flush(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      saver.dispose();
    };
  }, [saver]);

  const onChange = React.useCallback(
    (v: string) => {
      setValue(v);
      saver.change(v);
    },
    [saver],
  );
  const flush = React.useCallback(() => saver.flush(), [saver]);
  return { value, onChange, state, flush };
}

/** The quiet "Saving… / Saved / Couldn't save" line under a note. */
export function AutosaveStatus({
  state,
  onRetry,
  className,
}: {
  state: AutosaveState;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <span role="status" className={cn("inline-flex min-h-4 items-center gap-1 text-caption", className)}>
      {state === "saving" && <span className="text-fg-subtle">Saving…</span>}
      {state === "saved" && (
        <span className="inline-flex items-center gap-1 text-fg-muted">
          <Check weight="bold" className="size-3 text-success-fg" aria-hidden />
          Saved
        </span>
      )}
      {state === "error" && (
        <span className="text-danger-fg">
          Couldn&rsquo;t save.{" "}
          <button
            type="button"
            onClick={onRetry}
            className="cursor-pointer font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Try again
          </button>
        </span>
      )}
    </span>
  );
}
