"use client";
import * as React from "react";
import { useRouter } from "next/navigation";

const COOKIE = "pm-tz";

/**
 * Tells the server the browser's time zone (cookie) so "today" in plans matches the user's day. Refreshes the
 * page once when the zone changes (first visit, travel).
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
    if (!tz) return;
    const current = document.cookie.split("; ").find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (current && decodeURIComponent(current) === tz) return;
    document.cookie = `${COOKIE}=${encodeURIComponent(tz)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    router.refresh();
  }, [router]);
  return null;
}
