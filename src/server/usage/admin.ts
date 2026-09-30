import "server-only";
import { getCurrentUser } from "@/server/auth";
import type { User } from "@/server/db/schema";

/**
 * Owner access for /admin and /api/admin/*: accounts listed in ADMIN_USER_IDS (preferred — user ids can't be
 * claimed by someone else) or ADMIN_EMAILS (comma-separated, case-insensitive). Unset → nobody. Everyone else
 * gets a plain 404 so the page's existence isn't revealed.
 *
 * Emails aren't verified at sign-up, so an address in ADMIN_EMAILS must already belong to the owner's account
 * (otherwise anyone could register it). The dashboard only shows aggregate numbers (no names or emails).
 */
export function adminUserIds(): ReadonlySet<string> {
  return new Set((process.env.ADMIN_USER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
}

export function adminEmails(): ReadonlySet<string> {
  // read per call (cheap, and scripts can set it); config.ts has no field for it yet
  const raw = process.env.ADMIN_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 2 && e.includes("@")),
  );
}

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return adminEmails().has(email.trim().toLowerCase());
}

/** Is this account an owner (ADMIN_USER_IDS or ADMIN_EMAILS)? */
export function isAdminUser(user: { id: string; email: string } | null | undefined): boolean {
  if (!user) return false;
  return adminUserIds().has(user.id) || isAdminEmail(user.email);
}

/** The signed-in owner, or null (signed out, or not an owner). */
export async function getAdminUser(): Promise<User | null> {
  const user = await getCurrentUser();
  return isAdminUser(user) ? user : null;
}
