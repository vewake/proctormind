import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { isRoleId, matchRolePreset } from "@/lib/roles";
import type { SysDesignLevel } from "@/lib/diagram";
import type { ExperienceLevel, RoleId } from "@/lib/types";

/** Small helpers shared by the Labs server modules (system design + frontend tasks). */

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

export function log(msg: string): void {
  console.info(`[labs] ${msg}`);
}

/** Runs `fn` with an AbortSignal that fires after `ms`; rejects on timeout. */
export async function timeboxed<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error(`timed out after ${Math.round(ms / 1000)} s`));
    }, ms);
  });
  try {
    return await Promise.race([fn(ctrl.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Lowercase, hyphens/underscores → spaces, whitespace collapsed ("Fan-Out" → "fan out"). */
export function normalizeText(s: string): string {
  return s.toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const kwCache = new Map<string, RegExp>();

/** Keyword match at a word start ("shard" matches "sharding", not "reshard"). `text` must be normalizeText'd. */
export function hasKeyword(text: string, keyword: string): boolean {
  const kw = normalizeText(keyword).trim();
  if (!kw) return false;
  let re = kwCache.get(kw);
  if (!re) {
    re = new RegExp(`(?:^|[^a-z0-9])${escapeRe(kw)}`);
    if (kwCache.size > 2000) kwCache.clear();
    kwCache.set(kw, re);
  }
  return re.test(text);
}

const LEVEL_OF: Record<ExperienceLevel, SysDesignLevel> = {
  student: "junior",
  new_grad: "junior",
  junior: "junior",
  mid: "mid",
  senior: "senior",
};

/** Role preset + level for the Labs defaults, from the profile (Software Engineer / junior when missing). */
export function labsProfile(userId: string): { roleId: RoleId; level: SysDesignLevel; targetRole: string } {
  const row = db
    .select({ roleId: schema.profiles.roleId, targetRole: schema.profiles.targetRole, level: schema.profiles.experienceLevel })
    .from(schema.profiles)
    .where(eq(schema.profiles.userId, userId))
    .get();
  const roleId = row?.roleId && isRoleId(row.roleId) ? row.roleId : matchRolePreset(row?.targetRole);
  return { roleId, level: LEVEL_OF[row?.level ?? "new_grad"] ?? "junior", targetRole: row?.targetRole ?? "Software Engineer" };
}
