"use client";
import * as React from "react";
import { toast } from "sonner";
import { Download, FileCode } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { errorText } from "./bits";
import { exportFileName } from "./types";

function fileNameFrom(disposition: string | null): string | null {
  const m = disposition && /filename="([^"]+)"/.exec(disposition);
  return m ? m[1] : null;
}

/** Fetches GET /api/account/export and saves it as a file (errors stay on the page instead of downloading). */
export function useDataExport() {
  const [busy, setBusy] = React.useState(false);
  const download = React.useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/account/export", { cache: "no-store" });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new ApiError(res.status, data?.error ?? "Couldn't prepare your download.");
      }
      const blob = await res.blob();
      const name = fileNameFrom(res.headers.get("content-disposition")) ?? exportFileName();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success("Your data is downloading", { description: name });
    } catch (err) {
      toast.error("Couldn't download your data", { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, download };
}

export function ExportCard() {
  const { busy, download } = useDataExport();
  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
        <FileCode weight="duotone" className="size-6" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body-lg font-medium text-fg">Download my data</p>
        <p className="mt-1 text-small text-pretty text-fg-muted">
          One JSON file with your account, profile and resume, every session (questions, your answers, transcripts
          and reports), and your plan, stories, drills, saved questions and share links.
        </p>
        <p className="mt-2 text-caption text-fg-subtle">
          Your password and the answer keys behind questions aren&apos;t included. You can download it 3 times an hour.
        </p>
      </div>
      <Button variant="secondary" onClick={() => void download()} loading={busy} className="w-full sm:w-auto">
        {!busy && <Download aria-hidden />}
        {busy ? "Preparing…" : "Download"}
      </Button>
    </Card>
  );
}
