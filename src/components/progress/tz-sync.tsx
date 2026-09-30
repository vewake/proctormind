"use client";
import * as React from "react";
import { useRouter } from "next/navigation";

const TZ_COOKIE = "pm-tz";

function readCookie(name: string): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

/**
 * Keeps the `pm-tz` cookie on the browser's time zone so "today" and streaks follow the user's day
 * (the server reads it; UTC until it's set). Refreshes once when it changes. Renders nothing.
 */
export function TimeZoneSync() {
  const router = useRouter();
  React.useEffect(() => {
    let tz: string;
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return;
    }
    if (!tz || tz.length > 64 || readCookie(TZ_COOKIE) === tz) return;
    document.cookie = `${TZ_COOKIE}=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }, [router]);
  return null;
}
