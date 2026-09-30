import "server-only";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { checkRule, clientIpFromHeaders, type LimitKeys, type RuleName } from "./ratelimit";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (msg = "Bad request") => new HttpError(400, msg);
export const unauthorized = (msg = "Not signed in") => new HttpError(401, msg);
export const forbidden = (msg = "Forbidden") => new HttpError(403, msg);
export const notFound = (msg = "Not found") => new HttpError(404, msg);
export const conflict = (msg = "Conflict") => new HttpError(409, msg);
export const payloadTooLarge = (msg = "Request is too large") => new HttpError(413, msg);
export const tooManyRequests = (msg: string, retryAfterSec: number) =>
  new HttpError(429, msg, { "Retry-After": String(Math.max(1, Math.ceil(retryAfterSec))) });

export function json<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

/** Default cap for JSON bodies (the largest legit ones are webcam frames and code, well under this). */
export const MAX_JSON_BYTES = 2 * 1024 * 1024;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF guard for state-changing requests. The session cookie is SameSite=Lax, which already stops
 * cross-site POSTs — but not "same-site" ones from sibling subdomains, and not text/plain form posts that
 * smuggle JSON. A browser always sends Origin on cross-origin POSTs, so require it to match the host we were
 * reached on. No Origin (curl, server-to-server) is allowed: those carry no ambient browser cookies.
 */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) {
    const site = req.headers.get("sec-fetch-site");
    return !site || site === "same-origin" || site === "none";
  }
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false; // "null" and other opaque origins
  }
  const hosts = [req.headers.get("host"), req.headers.get("x-forwarded-host")]
    .filter((h): h is string => Boolean(h))
    .flatMap((h) => h.split(",").map((s) => s.trim()));
  return hosts.includes(host);
}

/**
 * Wraps a route handler: converts HttpError / ZodError into JSON error responses
 * shaped `{ error: string }`, and logs anything unexpected.
 *
 *   export const POST = route(async (req, ctx: RouteContext<"/api/x/[id]">) => { ... })
 */
export function route<Ctx = unknown>(
  handler: (req: Request, ctx: Ctx) => Promise<Response> | Response,
) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      if (!SAFE_METHODS.has(req.method) && !sameOrigin(req)) {
        throw forbidden("Cross-site request blocked");
      }
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) {
        return NextResponse.json({ error: err.message }, { status: err.status, headers: err.headers });
      }
      if (err instanceof ZodError) {
        const msg = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
        return NextResponse.json({ error: msg }, { status: 400 });
      }
      console.error(`[api] ${req.method} ${new URL(req.url).pathname} failed:`, err);
      return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}

/**
 * Read the whole request body, refusing (413) anything over `maxBytes` — from Content-Length up front, and
 * while streaming for chunked uploads, so an oversized body is never buffered.
 */
export async function readBody(req: Request, maxBytes: number, tooLarge = "Request is too large"): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) throw payloadTooLarge(tooLarge);
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw payloadTooLarge(tooLarge);
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw badRequest("Couldn't read the request body");
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

/** Parse and validate a JSON body (capped at `maxBytes`). Throws 400 on invalid JSON or schema mismatch. */
export async function readJson<T>(req: Request, schema: ZodType<T>, maxBytes = MAX_JSON_BYTES): Promise<T> {
  const bytes = await readBody(req, maxBytes);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw badRequest("Invalid JSON body");
  }
  return schema.parse(body);
}

/**
 * Abuse limit for a route: throws a friendly 429 (with Retry-After) when the rule's user / IP / account /
 * interview / global limits are exhausted. The client IP comes from the header server.ts stamps.
 */
export function rateLimit(req: Request, rule: RuleName, keys: Omit<LimitKeys, "ip"> = {}, cost = 1): void {
  const res = checkRule(rule, { ...keys, ip: clientIpFromHeaders(req.headers) }, cost);
  if (!res.ok) throw tooManyRequests(res.message, res.retryAfterSec);
}
