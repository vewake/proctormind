"use client";
import * as React from "react";
import { RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { themeScript } from "@/lib/theme";
import "./globals.css";

/**
 * Last-resort error page for failures in the root layout. It replaces the whole document, so it brings its own
 * <html>/<body>, global styles and the saved theme (fonts fall back to the system stack).
 */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const [retrying, startRetry] = React.useTransition();

  React.useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Something went wrong · ProctorMind</title>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-dvh flex-col bg-canvas text-fg antialiased">
        <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-4 sm:px-6">
          {/* plain links (full reload): this page renders outside the root layout and the router may be what failed */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full reload on purpose */}
          <a href="/" aria-label="ProctorMind home" className="rounded-lg">
            <Logo />
          </a>
        </header>
        <main className="flex flex-1 items-center justify-center px-4 pb-24 sm:px-6">
          <div className="flex max-w-md flex-col items-center text-center">
            <h1 className="text-display-sm font-semibold tracking-[-0.035em] text-balance sm:text-display">
              Something went wrong.
            </h1>
            <p className="mt-4 text-body-lg text-pretty text-fg-muted">
              ProctorMind hit an unexpected error. Try again, and if it keeps happening, reload the page.
            </p>
            <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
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
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full reload on purpose */}
                <a href="/">Back to home</a>
              </Button>
            </div>
            {error.digest && (
              <p className="mt-8 text-caption text-fg-subtle">
                Reference{" "}
                <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-fg-muted">{error.digest}</code>
              </p>
            )}
          </div>
        </main>
      </body>
    </html>
  );
}
