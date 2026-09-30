import * as React from "react";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";

/** Full-screen frame for 404 / error pages: logo bar, soft mesh, centred message. */
export function StatusPage({
  code,
  title,
  description,
  actions,
  footnote,
}: {
  code: React.ReactNode;
  title: string;
  description: React.ReactNode;
  actions: React.ReactNode;
  footnote?: React.ReactNode;
}) {
  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[640px] overflow-hidden [mask-image:linear-gradient(to_bottom,black_30%,transparent)]"
      >
        <div className="mesh opacity-40 dark:opacity-30" />
        <div className="absolute inset-0 bg-grid opacity-50 [mask-image:radial-gradient(ellipse_60%_60%_at_50%_0%,black,transparent)]" />
      </div>

      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="ProctorMind home" className="rounded-lg">
          <Logo />
        </Link>
        <ThemeToggle />
      </header>

      <main id="main" className="flex flex-1 items-center justify-center px-4 pt-8 pb-24 sm:px-6">
        <div className="flex max-w-xl flex-col items-center text-center">
          <div
            aria-hidden
            className="text-gradient text-[6.5rem] leading-none font-semibold tracking-[-0.06em] select-none sm:text-[9rem]"
          >
            {code}
          </div>
          <h1 className="mt-6 text-display-sm font-semibold tracking-[-0.035em] text-balance sm:text-display">{title}</h1>
          <p className="mt-4 max-w-md text-body-lg leading-relaxed text-pretty text-fg-muted sm:text-lead">
            {description}
          </p>
          <div className="mt-9 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
            {actions}
          </div>
          {footnote && <div className="mt-8 text-caption text-fg-subtle">{footnote}</div>}
        </div>
      </main>
    </div>
  );
}
