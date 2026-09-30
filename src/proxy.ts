import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic auth gate (cookie presence only). Real checks happen in layouts / route handlers.
 * Auth pages are not redirected here — a stale cookie would loop; the pages check the session themselves.
 */
const PROTECTED = [
  "/dashboard",
  "/onboarding",
  "/profile",
  "/interview",
  "/report",
  "/plan",
  "/stories",
  "/review",
  "/onsite",
  "/progress",
  "/replay",
  "/drills",
  "/resume-coach",
  "/labs",
  "/saved",
  "/account",
  "/admin",
];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has("pm_session");
  if (!hasSession && PROTECTED.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
