"use client";
import * as React from "react";
import Link from "next/link";
import { RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Orb } from "@/components/marketing/orb";
import { StatusPage } from "@/components/shell/status-page";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const [retrying, startRetry] = React.useTransition();

  React.useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <StatusPage
      code={<Orb size={88} className="mb-2" />}
      title="Something went wrong."
      description="An unexpected error interrupted this page. Try again, and if it keeps happening, head back home and start fresh."
      actions={
        <>
          <Button
            variant="contrast"
            size="lg"
            loading={retrying}
            onClick={() => startRetry(() => retry())}
            className="w-full sm:w-auto"
          >
            {!retrying && <RotateCcw />}
            Try again
          </Button>
          <Button asChild variant="secondary" size="lg" className="w-full sm:w-auto">
            <Link href="/">Back to home</Link>
          </Button>
        </>
      }
      footnote={
        error.digest ? (
          <>
            Reference{" "}
            <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-fg-muted">{error.digest}</code>
          </>
        ) : undefined
      }
    />
  );
}
