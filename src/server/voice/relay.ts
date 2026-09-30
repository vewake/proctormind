/**
 * Deepgram WebSocket relays, mounted by the custom server (server.ts). They run OUTSIDE the Next.js bundle:
 * do not import "server-only" or modules that do (config.ts, db/index.ts, auth.ts …). Env comes from
 * process.env (loaded by server.ts via @next/env); sessions are checked with a private read-only SQLite handle.
 *
 * /ws/stt → Deepgram Flux (/v2/listen, conversational STT with model-based end-of-turn detection)
 *   client → relay : binary 16 kHz mono linear16 PCM (80 ms frames); JSON {"type":"Configure", keyterms?, thresholds?}
 *                    (validated + forwarded; replaces the keyterm list), {"type":"CloseStream"}. KeepAlive is
 *                    swallowed: Flux rejects it — the client streams silence while muted instead.
 *   relay → client : Flux JSON verbatim (Connected, TurnInfo{StartOfTurn|Update|EagerEndOfTurn|TurnResumed|EndOfTurn},
 *                    ConfigureSuccess/Failure, Error)
 * /ws/tts → Deepgram Aura streaming TTS (/v1/speak, linear16 24 kHz)
 *   client → relay : JSON {"type":"Speak","text"} | {"type":"Flush"} | {"type":"Clear"} | {"type":"Close"}
 *   relay → client : binary PCM, JSON Metadata / Flushed / Cleared / Warning. The upstream is opened on connect
 *                    (warm) and re-opened if Deepgram drops it; a drop emits {"type":"Cleared","synthetic":true}
 *                    so the client stops waiting for audio that will never come.
 *
 * Handshake rejections: 401 (no/invalid session), 403 (origin / interview ownership), 429 (too many streams /
 * connection attempts / daily voice budget used up), 503 (Deepgram off). Close codes: 4001 upstream failed or the
 * sign-in session ended (signed out, password changed, account deleted — re-checked every 60 s), 4002 session
 * cap, 4003 daily voice budget reached, 1008 message-rate abuse, 1009 backlog overflow, 1011 error.
 *
 * Abuse limits (src/server/ratelimit.ts): ≤ 2 concurrent sockets of each kind per user, upgrade attempts per
 * user and per client IP, per-connection message rates, STT audio at ≤ 2× real time, TTS characters per
 * second, and daily per-user / process-wide Deepgram budgets (audio seconds, spoken characters).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import Database from "better-sqlite3";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import { MAX_SOCKETS_PER_USER, budgetLeft, checkRule, clientIpOf, takeBudget } from "../ratelimit";

const COOKIE_NAME = "pm_session";
const MAX_SESSION_MS = 2 * 60 * 60 * 1000;
/** 80 ms of 16 kHz linear16 is 2.5 KB; control messages are ≤ 8 KB */
const MAX_FRAME_BYTES = 64 * 1024;
const MAX_PENDING_BYTES = 2 * 1024 * 1024;
const PING_MS = 30_000;
/** open sockets re-check their sign-in session this often (sign-out / password change / deletion end them) */
const SESSION_CHECK_MS = 60_000;
const MAX_CONTROL_BYTES = 8 * 1024;
/** 16 kHz × 16-bit mono */
const AUDIO_BYTES_PER_SEC = 32_000;
/** STT audio is billed as it streams: charge the daily budget in chunks of this many seconds */
const STT_CHARGE_SEC = 10;

/** always-on base vocabulary (the client's Configure replaces it with the per-question list) */
const BASE_KEYTERMS = ["big O", "O of n", "O of n log n", "hash map", "binary search", "dynamic programming", "memoization", "two pointers", "sliding window", "time complexity"];

// ───────────────────────────── session auth (read-only SQLite) ─────────────────────────────

interface Stmts {
  session: Database.Statement<[string], { user_id: string; expires_at: string }>;
  interview: Database.Statement<[string, string], { id: string }>;
}

let dbHandle: { db: Database.Database; stmts: Stmts } | null = null;

function openDb(): Stmts | null {
  if (dbHandle) return dbHandle.stmts;
  const file = path.resolve(process.env.DATABASE_PATH ?? "data/proctormind.db");
  if (!fs.existsSync(file)) return null;
  try {
    const db = new Database(file, { readonly: true, fileMustExist: true });
    db.pragma("busy_timeout = 2000");
    const stmts: Stmts = {
      session: db.prepare("SELECT user_id, expires_at FROM auth_sessions WHERE id = ?"),
      interview: db.prepare("SELECT id FROM interviews WHERE id = ? AND user_id = ?"),
    };
    dbHandle = { db, stmts };
    return stmts;
  } catch (err) {
    // tables may not exist yet (migrations run on first Next-side DB use) — retry next time
    console.error("[voice-relay] cannot open database:", errMsg(err));
    return null;
  }
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

type AuthResult = { ok: true; userId: string; sessionId: string } | { ok: false; status: number; reason: string };

function authenticate(req: IncomingMessage, interviewId: string | null): AuthResult {
  const token = readCookie(req.headers.cookie, COOKIE_NAME);
  if (!token) return { ok: false, status: 401, reason: "no session cookie" };
  const stmts = openDb();
  if (!stmts) return { ok: false, status: 401, reason: "database unavailable" };
  try {
    const sessionId = crypto.createHash("sha256").update(token).digest("hex");
    const row = stmts.session.get(sessionId);
    if (!row || row.expires_at <= new Date().toISOString()) return { ok: false, status: 401, reason: "invalid or expired session" };
    if (interviewId && !stmts.interview.get(interviewId, row.user_id)) {
      return { ok: false, status: 403, reason: "interview not owned by user" };
    }
    return { ok: true, userId: row.user_id, sessionId };
  } catch (err) {
    return { ok: false, status: 401, reason: `session lookup failed: ${errMsg(err)}` };
  }
}

/**
 * Is the sign-in session behind an open socket still valid? Sign-out, a password change (other sessions are
 * deleted) and account deletion (cascade) remove the row. A failed lookup (e.g. the database is busy) keeps the
 * socket — the next check decides.
 */
function sessionStillValid(sessionId: string, userId: string): boolean {
  const stmts = openDb();
  if (!stmts) return true;
  try {
    const row = stmts.session.get(sessionId);
    return Boolean(row && row.user_id === userId && row.expires_at > new Date().toISOString());
  } catch (err) {
    console.warn(`[voice-relay] session re-check failed: ${errMsg(err)}`);
    return true;
  }
}

/** Reject cross-site WebSocket hijacking: a browser Origin must match the Host we were reached on. */
function originAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser client; the session cookie still gates access
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = [req.headers.host, headerValue(req.headers["x-forwarded-host"])]
    .filter((h): h is string => Boolean(h))
    .flatMap((h) => h.split(",").map((s) => s.trim()));
  const extra = (process.env.STT_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return hosts.includes(originHost) || extra.includes(origin);
}

function headerValue(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Per-connection token bucket (messages, bytes or characters per second). */
class Meter {
  private tokens: number;
  private at = Date.now();
  constructor(
    private readonly burst: number,
    private readonly perSec: number,
  ) {
    this.tokens = burst;
  }
  take(n = 1): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.at) / 1000) * this.perSec);
    this.at = now;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

function reject(socket: Duplex, status: number, message: string): void {
  const reason = { 401: "Unauthorized", 403: "Forbidden", 429: "Too Many Requests", 503: "Service Unavailable" }[status];
  const body = JSON.stringify({ error: message });
  try {
    socket.write(
      `HTTP/1.1 ${status} ${reason ?? "Error"}\r\nConnection: close\r\nContent-Type: application/json\r\n` +
        `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
  } finally {
    socket.destroy();
  }
}

// ───────────────────────────── shared upgrade gate ─────────────────────────────

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES, perMessageDeflate: false });
const activeStreams = new Map<string, number>();

type SignedIn = () => boolean;

function gate(
  kind: "stt" | "tts",
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  onClient: (client: WebSocket, userId: string, apiKey: string, signedIn: SignedIn) => void,
): void {
  socket.on("error", () => socket.destroy());
  const apiKey = process.env.DEEPGRAM_API_KEY ?? "";
  if (!apiKey || process.env.DEEPGRAM_DISABLED === "1") return reject(socket, 503, "Deepgram is not configured");
  if (!originAllowed(req)) {
    console.warn(`[${kind}] rejected origin ${req.headers.origin ?? "?"}`);
    return reject(socket, 403, "Origin not allowed");
  }
  const url = new URL(req.url ?? "/", "http://localhost");
  const auth = authenticate(req, url.searchParams.get("interviewId"));
  if (!auth.ok) {
    if (auth.reason !== "no session cookie") console.warn(`[${kind}] rejected: ${auth.reason}`);
    return reject(socket, auth.status, auth.status === 403 ? "Forbidden" : "Not signed in");
  }
  const key = `${kind}:${auth.userId}`;
  if ((activeStreams.get(key) ?? 0) >= MAX_SOCKETS_PER_USER) return reject(socket, 429, "Too many concurrent voice streams");
  const limited = checkRule("wsUpgrade", { user: auth.userId, ip: clientIpOf(req) });
  if (!limited.ok) return reject(socket, 429, limited.message);
  if (budgetLeft(kind === "stt" ? "sttSeconds" : "ttsChars", auth.userId) <= 0) {
    return reject(socket, 429, "Today's voice limit is used up");
  }
  // count the stream before the (async) handshake so parallel upgrades can't slip past the cap
  activeStreams.set(key, (activeStreams.get(key) ?? 0) + 1);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    const n = (activeStreams.get(key) ?? 1) - 1;
    if (n <= 0) activeStreams.delete(key);
    else activeStreams.set(key, n);
  };
  socket.once("close", release);
  const { userId, sessionId } = auth;
  wss.handleUpgrade(req, socket, head, (client) => {
    client.once("close", release);
    onClient(client, userId, apiKey, () => sessionStillValid(sessionId, userId));
  });
}

/** keeps a client socket honest: ping/pong liveness, a hard session cap, and a periodic sign-in re-check */
function supervise(client: WebSocket, tag: string, signedIn: SignedIn, onEnd: (code: number, reason: string) => void): () => void {
  let alive = true;
  client.on("pong", () => (alive = true));
  client.on("message", () => (alive = true));
  const ping = setInterval(() => {
    if (!alive) {
      console.warn(`${tag} client unresponsive, closing`);
      onEnd(1001, "client timeout");
      return;
    }
    alive = false;
    if (client.readyState === WebSocket.OPEN) client.ping();
  }, PING_MS);
  const cap = setTimeout(() => onEnd(4002, "session length limit reached"), MAX_SESSION_MS);
  const auth = setInterval(() => {
    if (signedIn()) return;
    console.warn(`${tag} sign-in session ended, closing`);
    onEnd(4001, "signed out");
  }, SESSION_CHECK_MS);
  return () => {
    clearInterval(ping);
    clearTimeout(cap);
    clearInterval(auth);
  };
}

function closeClient(client: WebSocket, code: number, reason: string): void {
  if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
    try {
      client.close(code, reason.slice(0, 120));
    } catch {
      client.terminate();
    }
  }
}

// ───────────────────────────── /ws/stt → Flux ─────────────────────────────

export function handleSttUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  gate("stt", req, socket, head, (client, userId, apiKey, signedIn) => sttBridge(client, userId, apiKey, signedIn));
}

function fluxUrl(): string {
  const params = new URLSearchParams({
    model: process.env.DEEPGRAM_FLUX_MODEL || "flux-general-en",
    encoding: "linear16",
    sample_rate: "16000",
    eot_threshold: process.env.DEEPGRAM_EOT_THRESHOLD || "0.7",
    eager_eot_threshold: process.env.DEEPGRAM_EAGER_EOT_THRESHOLD || "0.5",
  });
  for (const k of BASE_KEYTERMS) params.append("keyterm", k);
  return `wss://api.deepgram.com/v2/listen?${params.toString()}`;
}

/** Whitelisted, size-capped Flux Configure: {type, keyterms?: string[], thresholds?: {…numbers}} */
function sanitizeConfigure(msg: Record<string, unknown>): string | null {
  const out: { type: "Configure"; keyterms?: string[]; thresholds?: Record<string, number> } = { type: "Configure" };
  if (Array.isArray(msg.keyterms)) {
    const terms = msg.keyterms
      .filter((t): t is string => typeof t === "string")
      .map((t) => t.replace(/[\u0000-\u001f]/g, "").trim())
      .filter((t) => t.length > 0 && t.length <= 60)
      .slice(0, 100);
    let chars = 0;
    out.keyterms = terms.filter((t) => (chars += t.length) <= 3000);
  }
  if (msg.thresholds && typeof msg.thresholds === "object") {
    const allowed: Record<string, [number, number]> = { eot_threshold: [0.5, 0.9], eager_eot_threshold: [0.3, 0.9], eot_timeout_ms: [500, 10_000] };
    const th: Record<string, number> = {};
    for (const [k, [lo, hi]] of Object.entries(allowed)) {
      const v = (msg.thresholds as Record<string, unknown>)[k];
      if (typeof v === "number" && Number.isFinite(v)) th[k] = Math.min(hi, Math.max(lo, v));
    }
    if (Object.keys(th).length) out.thresholds = th;
  }
  return out.keyterms || out.thresholds ? JSON.stringify(out) : null;
}

function sttBridge(client: WebSocket, userId: string, apiKey: string, signedIn: SignedIn): void {
  const tag = `[stt ${userId.slice(0, 10)}]`;
  const pending: (Buffer | string)[] = [];
  let pendingBytes = 0;
  let closed = false;
  /** the client sends 12.5 audio frames/s plus the odd Configure */
  const messages = new Meter(200, 40);
  /** ≤ 2× real time sustained (Deepgram bills audio duration), with ~16 s of burst for reconnect backlogs */
  const audio = new Meter(16 * AUDIO_BYTES_PER_SEC, 2 * AUDIO_BYTES_PER_SEC);
  let unbilledBytes = 0;

  const upstream = new WebSocket(fluxUrl(), { headers: { Authorization: `Token ${apiKey}` }, perMessageDeflate: false, handshakeTimeout: 10_000 });
  const stopSupervision = supervise(client, tag, signedIn, shutdown);

  function shutdown(code: number, reason: string): void {
    if (closed) return;
    closed = true;
    stopSupervision();
    closeClient(client, code, reason);
    if (upstream.readyState === WebSocket.OPEN) {
      try {
        upstream.send(JSON.stringify({ type: "CloseStream" }));
      } catch {
        /* ignore */
      }
      setTimeout(() => upstream.terminate(), 2_000).unref();
    } else if (upstream.readyState === WebSocket.CONNECTING) upstream.terminate();
  }

  function toUpstream(data: Buffer | string): void {
    if (upstream.readyState === WebSocket.OPEN) upstream.send(data);
    else if (upstream.readyState === WebSocket.CONNECTING) {
      pendingBytes += data.length;
      if (pendingBytes > MAX_PENDING_BYTES) return shutdown(1009, "audio backlog overflow");
      pending.push(data);
    }
  }

  upstream.on("open", () => {
    for (const d of pending) upstream.send(d);
    pending.length = 0;
    pendingBytes = 0;
  });
  upstream.on("message", (data: RawData, isBinary: boolean) => {
    if (client.readyState === WebSocket.OPEN) client.send(rawToBuffer(data), { binary: isBinary });
  });
  upstream.on("unexpected-response", (_req, res) => {
    console.error(`${tag} flux handshake rejected: HTTP ${res.statusCode} ${headerValue(res.headers["dg-error"]) ?? ""}`.trim());
    shutdown(4001, `speech service rejected the connection (${res.statusCode})`);
  });
  upstream.on("error", (err) => {
    if (!closed) console.error(`${tag} flux socket error: ${errMsg(err)}`);
    shutdown(4001, "speech service error");
  });
  upstream.on("close", (code, reason) => {
    if (closed) return;
    const why = reason.toString();
    if (code !== 1000) console.error(`${tag} flux closed: ${code} ${why}`.trim());
    shutdown(code === 1000 ? 1000 : 4001, why || "speech service closed");
  });

  client.on("message", (data: RawData, isBinary: boolean) => {
    if (closed) return;
    const buf = rawToBuffer(data);
    if (!messages.take()) {
      console.warn(`${tag} message rate exceeded, closing`);
      return shutdown(1008, "message rate limit exceeded");
    }
    if (isBinary) {
      if (buf.length === 0) return;
      if (!audio.take(buf.length)) {
        console.warn(`${tag} audio faster than real time, closing`);
        return shutdown(1008, "audio rate limit exceeded");
      }
      unbilledBytes += buf.length;
      if (unbilledBytes >= STT_CHARGE_SEC * AUDIO_BYTES_PER_SEC) {
        unbilledBytes -= STT_CHARGE_SEC * AUDIO_BYTES_PER_SEC;
        if (!takeBudget("sttSeconds", userId, STT_CHARGE_SEC)) {
          console.warn(`${tag} daily speech-to-text budget reached`);
          return shutdown(4003, "daily voice limit reached");
        }
      }
      toUpstream(buf);
      return;
    }
    if (buf.length > MAX_CONTROL_BYTES) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(buf.toString("utf8")) as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg.type === "Configure") {
      const clean = sanitizeConfigure(msg);
      if (clean) toUpstream(clean);
    } else if (msg.type === "CloseStream") toUpstream(JSON.stringify({ type: "CloseStream" }));
    // anything else (incl. KeepAlive, which Flux rejects) is ignored
  });
  client.on("close", () => shutdown(1000, "client closed"));
  client.on("error", (err) => {
    if (!closed) console.error(`${tag} client socket error: ${errMsg(err)}`);
    shutdown(1011, "client error");
  });
}

// ───────────────────────────── /ws/tts → Aura streaming TTS ─────────────────────────────

export function handleTtsUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  // the client asks for its AudioContext rate so playback needs no resampling (whitelisted)
  const asked = new URL(req.url ?? "/", "http://localhost").searchParams.get("rate");
  const rate = asked && ["16000", "24000", "48000"].includes(asked) ? asked : "24000";
  gate("tts", req, socket, head, (client, userId, apiKey, signedIn) => ttsBridge(client, userId, apiKey, rate, signedIn));
}

function speakUrl(rate: string): string {
  const params = new URLSearchParams({
    model: process.env.DEEPGRAM_TTS_VOICE || "aura-2-thalia-en",
    encoding: "linear16",
    sample_rate: rate,
  });
  return `wss://api.deepgram.com/v1/speak?${params.toString()}`;
}

function ttsBridge(client: WebSocket, userId: string, apiKey: string, rate: string, signedIn: SignedIn): void {
  const tag = `[tts ${userId.slice(0, 10)}]`;
  let closed = false;
  let upstream: WebSocket | null = null;
  let queue: string[] = [];
  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** text sent upstream whose audio may still be outstanding */
  let outstanding = false;
  const stopSupervision = supervise(client, tag, signedIn, shutdown);
  const messages = new Meter(100, 20);
  /** speech runs at ~15 characters/s; a whole long reply may arrive at once */
  const chars = new Meter(6000, 150);

  function shutdown(code: number, reason: string): void {
    if (closed) return;
    closed = true;
    stopSupervision();
    if (retryTimer) clearTimeout(retryTimer);
    closeClient(client, code, reason);
    const u = upstream;
    upstream = null;
    if (u?.readyState === WebSocket.OPEN) {
      try {
        u.send(JSON.stringify({ type: "Close" }));
      } catch {
        /* ignore */
      }
      setTimeout(() => u.terminate(), 1_000).unref();
    } else u?.terminate();
  }

  function connect(): void {
    if (closed) return;
    const u = new WebSocket(speakUrl(rate), { headers: { Authorization: `Token ${apiKey}` }, perMessageDeflate: false, handshakeTimeout: 10_000 });
    upstream = u;
    u.on("open", () => {
      failures = 0;
      const q = queue;
      queue = [];
      for (const m of q) u.send(m);
    });
    u.on("message", (data: RawData, isBinary: boolean) => {
      if (client.readyState !== WebSocket.OPEN) return;
      if (!isBinary) {
        const text = rawToBuffer(data).toString("utf8");
        if (/"type"\s*:\s*"(Flushed|Cleared)"/.test(text)) outstanding = false;
        client.send(text);
      } else client.send(rawToBuffer(data), { binary: true });
    });
    u.on("unexpected-response", (_req, res) => {
      console.error(`${tag} aura handshake rejected: HTTP ${res.statusCode} ${headerValue(res.headers["dg-error"]) ?? ""}`.trim());
      if (res.statusCode === 401 || res.statusCode === 403) shutdown(4001, "speech service rejected the connection");
    });
    u.on("error", (err) => {
      if (!closed) console.error(`${tag} aura socket error: ${errMsg(err)}`);
    });
    u.on("close", () => {
      if (closed || upstream !== u) return;
      upstream = null;
      // audio for anything in flight is gone — tell the client so it doesn't wait for it
      if (outstanding && client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: "Cleared", synthetic: true }));
      outstanding = false;
      queue = [];
      if (++failures > 5) return shutdown(4001, "speech service unavailable");
      retryTimer = setTimeout(connect, Math.min(4_000, 250 * 2 ** failures));
    });
  }
  connect();

  client.on("message", (data: RawData, isBinary: boolean) => {
    if (closed || isBinary) return;
    if (!messages.take()) {
      console.warn(`${tag} message rate exceeded, closing`);
      return shutdown(1008, "message rate limit exceeded");
    }
    const buf = rawToBuffer(data);
    if (buf.length > MAX_CONTROL_BYTES) return;
    let msg: { type?: unknown; text?: unknown };
    try {
      msg = JSON.parse(buf.toString("utf8")) as { type?: unknown; text?: unknown };
    } catch {
      return;
    }
    let out: string | null = null;
    if (msg.type === "Speak" && typeof msg.text === "string" && msg.text.trim()) {
      const text = msg.text.slice(0, 2000);
      // over the per-connection rate or the daily budget: drop the text (a following Flush still gets its
      // Flushed, so the client doesn't hang) and tell the client
      if (!chars.take(text.length) || !takeBudget("ttsChars", userId, text.length)) {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ type: "Warning", code: "RATE_LIMITED", description: "speech limit reached; text dropped" }));
        }
        return;
      }
      out = JSON.stringify({ type: "Speak", text });
      outstanding = true;
    } else if (msg.type === "Flush" || msg.type === "Clear") out = JSON.stringify({ type: msg.type });
    if (!out) return;
    const u = upstream;
    if (u?.readyState === WebSocket.OPEN) u.send(out);
    else if (msg.type === "Clear") {
      // nothing upstream to clear: drop what's queued and acknowledge right away
      queue = queue.filter((m) => !m.includes('"Speak"') && !m.includes('"Flush"'));
      outstanding = false;
      if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: "Cleared", synthetic: true }));
    } else if (queue.length < 200) queue.push(out);
  });
  client.on("close", () => shutdown(1000, "client closed"));
  client.on("error", (err) => {
    if (!closed) console.error(`${tag} client socket error: ${errMsg(err)}`);
    shutdown(1011, "client error");
  });
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
