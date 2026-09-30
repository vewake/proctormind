"use client";
import * as React from "react";
import { api } from "@/lib/api";
import type { UsageView } from "@/server/usage/types";

/** Reuse one GET /api/usage for every meter on the page (and quick re-mounts) for this long. */
const MAX_AGE_MS = 20_000;

let shared: { at: number; promise: Promise<UsageView> } | null = null;

export function loadUsage(force = false): Promise<UsageView> {
  const now = Date.now();
  if (!force && shared && now - shared.at < MAX_AGE_MS) return shared.promise;
  const promise = api<{ usage: UsageView }>("/api/usage").then((r) => r.usage);
  const entry = { at: now, promise };
  shared = entry;
  // a failed load isn't cached: the next mount tries again
  promise.catch(() => {
    if (shared === entry) shared = null;
  });
  return promise;
}

export interface UsageState {
  usage: UsageView | null;
  /** the request failed — callers render nothing (the meter is a nice-to-have) */
  failed: boolean;
}

/** Today's allowances: `initial` from a server component when available, otherwise fetched once on mount. */
export function useUsage(initial?: UsageView | null): UsageState {
  const [state, setState] = React.useState<UsageState>({ usage: initial ?? null, failed: false });
  const hasInitial = initial != null;
  React.useEffect(() => {
    if (hasInitial) return;
    let alive = true;
    loadUsage().then(
      (usage) => {
        if (alive) setState({ usage, failed: false });
      },
      () => {
        if (alive) setState({ usage: null, failed: true });
      },
    );
    return () => {
      alive = false;
    };
  }, [hasInitial]);
  return state;
}
