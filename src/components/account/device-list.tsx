"use client";
import * as React from "react";
import { toast } from "sonner";
import { Browser, LogOut } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { LocalTime, errorText } from "./bits";
import type { DeviceSession, SessionsResponse } from "./types";

/** Where the user is signed in, with per-device and "everywhere else" sign-out. */
export function DeviceList({
  sessions,
  onChange,
}: {
  sessions: DeviceSession[];
  onChange: (sessions: DeviceSession[]) => void;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const others = sessions.filter((s) => !s.current).length;

  const signOut = async (id: string | "others") => {
    setBusy(id);
    try {
      const res = await api<SessionsResponse>(
        id === "others" ? "/api/account/sessions" : `/api/account/sessions/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      onChange(res.sessions);
      const n = res.signedOut ?? 0;
      toast.success(
        id === "others" ? `Signed out of ${n} other ${n === 1 ? "device" : "devices"}` : "Signed out of that device",
      );
    } catch (err) {
      toast.error("Couldn't sign out", { description: errorText(err) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-line">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-5 py-4 sm:gap-4 sm:px-6">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted ring-1 ring-line">
              <Browser className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body font-medium text-fg">
                <span>
                  Signed in <LocalTime iso={s.createdAt} withTime />
                </span>
                {s.current && <Badge tone="accent">This device</Badge>}
              </p>
              <p className="mt-0.5 text-caption text-fg-subtle">
                Stays signed in until <LocalTime iso={s.expiresAt} />
              </p>
            </div>
            {!s.current && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void signOut(s.id)}
                loading={busy === s.id}
                disabled={busy !== null}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
        {sessions.length === 0 && (
          <li className="px-5 py-4 text-small text-fg-muted sm:px-6">No active sign-ins. Refresh the page to check again.</li>
        )}
      </ul>
      <div className="flex flex-col gap-3 border-t border-line bg-surface-2/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="text-small text-fg-muted">
          {others > 0
            ? `Signed in on ${others} other ${others === 1 ? "device" : "devices"}.`
            : "You're only signed in here."}
        </p>
        <Button
          variant="secondary"
          size="sm"
          className="w-full sm:w-auto"
          onClick={() => void signOut("others")}
          loading={busy === "others"}
          disabled={others === 0 || busy !== null}
        >
          <LogOut aria-hidden />
          Sign out everywhere else
        </Button>
      </div>
    </Card>
  );
}
