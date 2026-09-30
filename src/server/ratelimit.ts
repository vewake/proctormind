import type { IncomingMessage } from "node:http";

/**
 * In-memory abuse and cost limits: token buckets (bursts) and fixed windows (daily caps / budgets), keyed by
 * user id, client IP, account email, interview id or "*" (process-wide).
 *
 * No `import "server-only"`: the voice relay (src/server/voice/relay.ts, loaded by the custom server outside
 * the Next bundle) uses this too. State lives on globalThis so every copy of this module in the process
 * (route bundles, HMR, the relay) shares one set of counters. Limits reset when the process restarts —
 * that is acceptable for abuse control; nothing here is billing-grade.
 *
 * Tune the numbers in RULES / BUDGETS below. They are sized so one genuine user can do several full
 * interviews a day without ever seeing a 429.
 */

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** `burst` tokens, refilled at one token per `every` ms. */
export interface BucketSpec {
  burst: number;
  every: number;
}

/** At most `limit` per fixed window of `window` ms (window starts at the first hit). */
export interface WindowSpec {
  limit: number;
  window: number;
  /** used in the 429 message, e.g. "interviews" */
  noun: string;
}

export type Dimension = "user" | "ip" | "account" | "interview" | "global";

export interface Rule {
  buckets?: Partial<Record<Dimension, BucketSpec>>;
  windows?: Partial<Record<Dimension, WindowSpec>>;
  /** friendly message for a burst limit */
  message?: string;
}

export const RULES = {
  signup: {
    buckets: { ip: { burst: 5, every: 5 * MIN }, global: { burst: 30, every: 1 * MIN } },
    windows: { ip: { limit: 20, window: DAY, noun: "sign-ups from this network" } },
    message: "Too many sign-ups from this network. Please wait a few minutes and try again.",
  },
  login: {
    buckets: {
      ip: { burst: 10, every: 1 * MIN },
      account: { burst: 6, every: 3 * MIN },
    },
    message: "Too many sign-in attempts. Please wait a few minutes and try again.",
  },
  resume: {
    buckets: { user: { burst: 5, every: 3 * MIN }, ip: { burst: 10, every: 1 * MIN } },
    windows: { user: { limit: 30, window: DAY, noun: "resume uploads" } },
    message: "You've uploaded several resumes in a row. Please wait a few minutes before trying again.",
  },
  profile: {
    buckets: { user: { burst: 20, every: 3 * SEC } },
  },
  interviewCreate: {
    buckets: { user: { burst: 4, every: 5 * MIN } },
    windows: {
      user: { limit: 10, window: DAY, noun: "new sessions" },
      ip: { limit: 40, window: DAY, noun: "new sessions from this network" },
      global: { limit: 200, window: DAY, noun: "new sessions on this server" },
    },
    message: "You've started several sessions in a row. Please wait a few minutes before starting another.",
  },
  turn: {
    buckets: { user: { burst: 40, every: 2 * SEC } },
    windows: { interview: { limit: 1200, window: DAY, noun: "interviewer replies in this session" } },
    message: "The interviewer needs a moment. Please slow down and try again in a few seconds.",
  },
  run: {
    buckets: { user: { burst: 15, every: 4 * SEC } },
    message: "You're running code very quickly. Please wait a few seconds and run again.",
  },
  submit: {
    buckets: { user: { burst: 10, every: 6 * SEC } },
    message: "Please wait a few seconds before submitting again.",
  },
  /** untimed practice: each `next` may start background generation for the lookahead */
  practiceNext: {
    buckets: { user: { burst: 20, every: 3 * SEC } },
    message: "You're moving through questions very quickly. Give it a few seconds and try again.",
  },
  /** practice hints / solutions */
  reveal: {
    buckets: { user: { burst: 30, every: 2 * SEC } },
    message: "Please wait a moment before asking for more help.",
  },
  practiceSettings: {
    buckets: { user: { burst: 10, every: 3 * SEC } },
    message: "Settings are changing very quickly. Please wait a few seconds.",
  },
  /** POST /api/interviews/:id/begin (starts the clock; idempotent) */
  begin: {
    buckets: { user: { burst: 10, every: 5 * SEC } },
  },
  /** communication drills: submitting a recorded take (feedback may call the model) */
  drill: {
    buckets: { user: { burst: 6, every: 20 * SEC } },
    windows: { user: { limit: 150, window: DAY, noun: "drill attempts" } },
    message: "You're recording takes very quickly. Give it a few seconds.",
  },
  /** resume coach (re)generation */
  resumeCoach: {
    buckets: { user: { burst: 3, every: 60 * SEC } },
    windows: { user: { limit: 30, window: DAY, noun: "resume reviews" } },
    message: "Give it a minute before reviewing your resume again.",
  },
  /** Labs: generating a new SQL / debug / review / notebook / system-design task (model call, budgeted) */
  labGenerate: {
    buckets: { user: { burst: 3, every: 60 * SEC } },
    message: "New tasks take a moment — please wait before asking for another.",
  },
  /** Labs: grading a system-design board (model call with an image, budgeted) */
  labGrade: {
    buckets: { user: { burst: 6, every: 20 * SEC } },
    windows: { user: { limit: 150, window: DAY, noun: "design reviews" } },
    message: "Give it a few seconds before asking for another review.",
  },
  /** GET /api/usage, GET /api/admin/stats (read-only) */
  usage: {
    buckets: { user: { burst: 20, every: 3 * SEC } },
  },
  /** saved questions: bookmark / note / label writes (notes autosave, so the burst is generous) */
  saved: {
    buckets: { user: { burst: 40, every: 2 * SEC } },
  },
  /** create / revoke report share links (public views are limited in src/server/progress/share.ts) */
  share: {
    buckets: { user: { burst: 10, every: 6 * SEC } },
    windows: { user: { limit: 100, window: DAY, noun: "share links" } },
  },
  proctor: {
    buckets: { user: { burst: 30, every: 2 * SEC } },
  },
  proctorFrame: {
    buckets: { user: { burst: 4, every: 15 * SEC } },
  },
  keyterms: {
    buckets: { user: { burst: 20, every: 3 * SEC } },
  },
  tts: {
    buckets: { user: { burst: 60, every: 1 * SEC } },
  },
  wsUpgrade: {
    buckets: { user: { burst: 12, every: 10 * SEC }, ip: { burst: 20, every: 5 * SEC } },
    message: "Too many voice connections. Please wait a few seconds.",
  },
} satisfies Record<string, Rule>;

export type RuleName = keyof typeof RULES;

/** Consumable daily budgets (amounts, not requests): per user and process-wide. */
export const BUDGETS = {
  /** Deepgram Aura characters (REST + WebSocket TTS) */
  ttsChars: { user: 80_000, global: 600_000, window: DAY, noun: "spoken characters" },
  /** Deepgram Flux audio seconds */
  sttSeconds: { user: 2 * 3600, global: 30 * 3600, window: DAY, noun: "seconds of transcribed audio" },
  /** verified AI coding problems (LLM + sandbox heavy) */
  genCoding: { user: 25, global: 300, window: DAY, noun: "generated coding problems" },
  /** generated MCQ / conceptual questions */
  genOther: { user: 120, global: 1500, window: DAY, noun: "generated questions" },
} as const;

export type BudgetName = keyof typeof BUDGETS;

/** Max concurrent voice sockets per user, per kind (stt / tts). */
export const MAX_SOCKETS_PER_USER = 2;

// ───────────────────────────── state ─────────────────────────────

interface Bucket {
  tokens: number;
  at: number;
}
interface Win {
  start: number;
  n: number;
  window: number;
}
interface Store {
  buckets: Map<string, Bucket>;
  windows: Map<string, Win>;
  sweptAt: number;
}

const g = globalThis as typeof globalThis & { __pmRateLimit?: Store };

function state(): Store {
  const s = (g.__pmRateLimit ??= { buckets: new Map(), windows: new Map(), sweptAt: Date.now() });
  const now = Date.now();
  if (now - s.sweptAt > 5 * MIN || s.buckets.size + s.windows.size > 50_000) sweep(s, now);
  return s;
}

/** Drop buckets that have refilled completely and windows that have expired. */
function sweep(s: Store, now: number): void {
  s.sweptAt = now;
  for (const [k, b] of s.buckets) if (now - b.at > HOUR) s.buckets.delete(k);
  for (const [k, w] of s.windows) if (now - w.start >= w.window) s.windows.delete(k);
}

function refill(spec: BucketSpec, b: Bucket | undefined, now: number): number {
  if (!b) return spec.burst;
  return Math.min(spec.burst, b.tokens + (now - b.at) / spec.every);
}

function windowUsed(w: Win | undefined, now: number): number {
  return w && now - w.start < w.window ? w.n : 0;
}

// ───────────────────────────── rules ─────────────────────────────

export type LimitKeys = Partial<Record<Dimension, string | null | undefined>>;

export type LimitResult = { ok: true } | { ok: false; retryAfterSec: number; message: string };

function humanWait(sec: number): string {
  if (sec < 90) return `${Math.max(1, Math.ceil(sec))} seconds`;
  if (sec < 90 * 60) return `${Math.ceil(sec / 60)} minutes`;
  return `${Math.ceil(sec / 3600)} hours`;
}

function keyFor(dim: Dimension, keys: LimitKeys): string | null {
  if (dim === "global") return "*";
  const v = keys[dim];
  return v ? String(v).slice(0, 200) : null;
}

/**
 * Check every dimension of `rule` for which a key is given; consume one token/unit from each only when all
 * of them allow it (a request rejected by the IP limit doesn't also burn the user's tokens).
 */
export function checkRule(name: RuleName, keys: LimitKeys, cost = 1): LimitResult {
  const rule: Rule = RULES[name];
  const s = state();
  const now = Date.now();
  const takeBuckets: [string, BucketSpec, number][] = [];
  const takeWindows: [string, WindowSpec][] = [];

  for (const [dim, spec] of Object.entries(rule.buckets ?? {}) as [Dimension, BucketSpec][]) {
    const key = keyFor(dim, keys);
    if (!key) continue;
    const id = `${name}:${dim}:${key}`;
    const tokens = refill(spec, s.buckets.get(id), now);
    if (tokens < cost) {
      const retryAfterSec = Math.ceil(((cost - tokens) * spec.every) / 1000);
      return {
        ok: false,
        retryAfterSec,
        message: rule.message ?? `You're doing that too often. Please try again in ${humanWait(retryAfterSec)}.`,
      };
    }
    takeBuckets.push([id, spec, tokens]);
  }

  for (const [dim, spec] of Object.entries(rule.windows ?? {}) as [Dimension, WindowSpec][]) {
    const key = keyFor(dim, keys);
    if (!key) continue;
    const id = `${name}:${dim}:${key}`;
    const w = s.windows.get(id);
    if (windowUsed(w, now) + cost > spec.limit) {
      const retryAfterSec = Math.ceil(((w?.start ?? now) + spec.window - now) / 1000);
      const who = dim === "global" ? "This server has" : "You've";
      return {
        ok: false,
        retryAfterSec,
        message: `${who} reached the limit of ${spec.limit} ${spec.noun} for today. It resets in about ${humanWait(retryAfterSec)}.`,
      };
    }
    takeWindows.push([id, spec]);
  }

  for (const [id, , tokens] of takeBuckets) s.buckets.set(id, { tokens: tokens - cost, at: now });
  for (const [id, spec] of takeWindows) {
    const w = s.windows.get(id);
    if (w && now - w.start < w.window) w.n += cost;
    else s.windows.set(id, { start: now, n: cost, window: spec.window });
  }
  return { ok: true };
}

/** Forget a bucket (e.g. the per-account login bucket after a successful sign-in). */
export function resetBucket(name: RuleName, dim: Dimension, key: string): void {
  state().buckets.delete(`${name}:${dim}:${key.slice(0, 200)}`);
}

// ───────────────────────────── budgets ─────────────────────────────

/**
 * Consume `amount` of a daily budget for the user (and process-wide). Returns false — consuming nothing —
 * when either would be exceeded.
 */
export function takeBudget(name: BudgetName, userId: string, amount = 1): boolean {
  const spec = BUDGETS[name];
  const s = state();
  const now = Date.now();
  const ids: [string, number][] = [
    [`budget:${name}:user:${userId}`, spec.user],
    [`budget:${name}:global`, spec.global],
  ];
  for (const [id, limit] of ids) if (windowUsed(s.windows.get(id), now) + amount > limit) return false;
  for (const [id] of ids) {
    const w = s.windows.get(id);
    if (w && now - w.start < w.window) w.n += amount;
    else s.windows.set(id, { start: now, n: amount, window: spec.window });
  }
  return true;
}

/** Amount of the budget still available to the user right now. */
export function budgetLeft(name: BudgetName, userId: string): number {
  const spec = BUDGETS[name];
  const s = state();
  const now = Date.now();
  return Math.max(
    0,
    Math.min(
      spec.user - windowUsed(s.windows.get(`budget:${name}:user:${userId}`), now),
      spec.global - windowUsed(s.windows.get(`budget:${name}:global`), now),
    ),
  );
}

// ───────────────────────────── client IP ─────────────────────────────

/** Set by server.ts on every HTTP request (any client-sent value is overwritten). */
export const CLIENT_IP_HEADER = "x-pm-client-ip";

function isLoopback(addr: string | undefined): boolean {
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

/**
 * The real client address of a raw Node request. Behind the Cloudflare tunnel every connection comes from
 * cloudflared on 127.0.0.1, so CF-Connecting-IP (set by Cloudflare's edge, not spoofable through it) is
 * trusted — but only when the TCP peer is loopback; a direct connection's own address wins otherwise.
 */
export function clientIpOf(req: IncomingMessage): string {
  const peer = req.socket?.remoteAddress;
  if (isLoopback(peer)) {
    const cf = req.headers["cf-connecting-ip"];
    const v = (Array.isArray(cf) ? cf[0] : cf)?.trim();
    if (v && v.length <= 64 && /^[0-9a-fA-F:.]+$/.test(v)) return v;
  }
  return peer?.replace(/^::ffff:/, "") || "unknown";
}

/**
 * Client IP inside a Next route handler (from the header server.ts stamps). Null when the app is served
 * without the custom server (plain `next dev`): per-IP limits are then skipped rather than shared.
 */
export function clientIpFromHeaders(headers: Headers): string | null {
  return headers.get(CLIENT_IP_HEADER) || null;
}
