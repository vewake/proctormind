import "server-only";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { eq, lt } from "drizzle-orm";
import { db, schema } from "./db";
import { config } from "./config";
import { unauthorized } from "./http";
import type { User } from "./db/schema";
import type { UserView } from "@/lib/types";

const scrypt = promisify(crypto.scrypt) as (
  pw: string,
  salt: string,
  len: number,
  opts: crypto.ScryptOptions,
) => Promise<Buffer>;

/**
 * scrypt cost: N=2^15, r=8, p=3 (32 MiB, one of OWASP's equivalent settings to N=2^17/p=1 at a quarter of
 * the memory — a login storm can't exhaust the host). Stored as `scrypt$N=…,r=…,p=…$salt$hex`; hashes from
 * before (`scrypt$salt$hex`, Node defaults N=2^14/r=8/p=1) still verify and are upgraded on the next login.
 */
const SCRYPT = { N: 1 << 15, r: 8, p: 3 } as const;
const LEGACY_SCRYPT = { N: 1 << 14, r: 8, p: 1 } as const;
const SCRYPT_MAXMEM = 128 * 1024 * 1024;

function scryptParams(spec: string): crypto.ScryptOptions | null {
  const m = /^N=(\d+),r=(\d+),p=(\d+)$/.exec(spec);
  if (!m) return null;
  const [N, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // refuse absurd parameters from a tampered row rather than burning CPU/memory on them
  if (N < 1024 || N > 1 << 17 || (N & (N - 1)) !== 0 || r < 1 || r > 16 || p < 1 || p > 16) return null;
  return { N, r, p };
}

export function newId(prefix = ""): string {
  return prefix + crypto.randomBytes(12).toString("base64url");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64, { ...SCRYPT, maxmem: SCRYPT_MAXMEM });
  return `scrypt$N=${SCRYPT.N},r=${SCRYPT.r},p=${SCRYPT.p}$${salt}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  let params: crypto.ScryptOptions | null;
  let salt: string | undefined;
  let hex: string | undefined;
  if (parts.length === 3) {
    [, salt, hex] = parts;
    params = LEGACY_SCRYPT;
  } else {
    params = scryptParams(parts[1] ?? "");
    [, , salt, hex] = parts;
  }
  if (parts[0] !== "scrypt" || !params || !salt || !hex) return false;
  const key = await scrypt(password, salt, 64, { ...params, maxmem: SCRYPT_MAXMEM });
  const expected = Buffer.from(hex, "hex");
  return expected.length === key.length && crypto.timingSafeEqual(expected, key);
}

/** True when a stored hash uses weaker parameters than today's (rehash it after a successful login). */
export function needsRehash(stored: string): boolean {
  return !stored.startsWith(`scrypt$N=${SCRYPT.N},r=${SCRYPT.r},p=${SCRYPT.p}$`);
}

let dummyHash: Promise<string> | null = null;

/**
 * Burn the same scrypt work as a real check. Login calls this for unknown emails so response time doesn't
 * reveal whether an account exists.
 */
export async function fakePasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword(crypto.randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummyHash);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Creates a session row and sets the httpOnly cookie. Call from a route handler. */
export async function startSession(userId: string): Promise<void> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + config.auth.sessionDays * 86_400_000);
  // housekeeping: expired sessions are useless, drop them (cheap; sign-in is rate limited)
  db.delete(schema.authSessions).where(lt(schema.authSessions.expiresAt, new Date().toISOString())).run();
  db.insert(schema.authSessions)
    .values({ id: hashToken(token), userId, expiresAt: expires.toISOString() })
    .run();
  (await cookies()).set(config.auth.cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(config.auth.cookieName)?.value;
  if (token) db.delete(schema.authSessions).where(eq(schema.authSessions.id, hashToken(token))).run();
  jar.delete(config.auth.cookieName);
}

/** Returns the signed-in user or null. Safe in server components and route handlers. */
export async function getCurrentUser(): Promise<User | null> {
  const token = (await cookies()).get(config.auth.cookieName)?.value;
  if (!token) return null;
  const row = db
    .select({ user: schema.users, expiresAt: schema.authSessions.expiresAt })
    .from(schema.authSessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.authSessions.userId))
    .where(eq(schema.authSessions.id, hashToken(token)))
    .get();
  if (!row || row.expiresAt < new Date().toISOString()) return null;
  return row.user;
}

/** Route-handler guard: returns the user or throws 401. */
export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw unauthorized();
  return user;
}

export function toUserView(u: User): UserView {
  return { id: u.id, email: u.email, name: u.name, onboarded: u.onboarded, createdAt: u.createdAt };
}
