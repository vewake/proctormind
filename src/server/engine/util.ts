import "server-only";

/** Small helpers shared by the engine modules. */

/** 32-bit FNV-1a hash of a string (deterministic, fast). */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // final avalanche (murmur3 fmix32) so nearby strings spread over [0, 2^32)
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic value in [0, 1) derived from the given parts. */
export function unitHash(...parts: (string | number)[]): number {
  return hash32(parts.join(":")) / 4294967296;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function round(n: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** "a", "a and b", "a, b and c" */
export function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`timed out after ${ms}ms`);
  }
}

/**
 * Runs `fn` with an AbortSignal that fires after `ms`, and rejects with TimeoutError at that
 * point even if the callee ignores the signal. Used to time-box LLM calls.
 */
export async function timeboxed<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TimeoutError(ms));
    }, ms);
  });
  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// ───────────── process-local state (survives dev HMR re-evaluation) ─────────────

interface EngineGlobals {
  locks: Map<string, Promise<void>>;
  prefetches: Map<string, Promise<void>>;
  lastFrameAt: Map<string, number>;
  lastEventAt: Map<string, number>;
  runsInFlight: Set<string>;
  /** interview → sessions completed in the background still settling their last item (the report waits) */
  settling: Map<string, Promise<void>>;
}

const g = globalThis as unknown as { __pmEngine?: EngineGlobals };
export const engineGlobals: EngineGlobals = (g.__pmEngine ??= {
  locks: new Map(),
  prefetches: new Map(),
  lastFrameAt: new Map(),
  lastEventAt: new Map(),
  runsInFlight: new Set(),
  settling: new Map(),
});
// an object created by an older version of this module (dev HMR) lacks newer fields
engineGlobals.settling ??= new Map();

/**
 * Serializes async work per key (e.g. per interview) so double-clicks on submit/next
 * cannot interleave. Single-process only — fine for this app's custom server.
 */
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const { locks } = engineGlobals;
  const prev = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((resolve) => (release = resolve));
  const tail = prev.then(() => mine);
  locks.set(key, tail);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (locks.get(key) === tail) locks.delete(key);
  }
}
