/**
 * Returns `next` only if it is a same-origin relative path we are happy to redirect to after auth.
 * Rejects protocol-relative (`//evil.com`), backslash tricks (`/\evil.com`), control characters and
 * the auth pages themselves (which would loop). Client- and server-safe.
 */
export function safeNext(next: string | string[] | null | undefined): string | null {
  const value = Array.isArray(next) ? next[0] : next;
  if (!value || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return null;
  const path = value.split(/[?#]/)[0];
  if (path === "/login" || path === "/signup") return null;
  return value;
}

/** Where a user should land after signing in when no (valid) `next` was given. */
export function homeFor(user: { onboarded: boolean }): string {
  return user.onboarded ? "/dashboard" : "/onboarding";
}
