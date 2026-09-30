import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Search } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Not found" };

/** In-app 404 (e.g. a report that doesn't exist): a quiet empty state inside the app frame — no second logo. */
export default function AppNotFound() {
  return (
    <Card className="mx-auto mt-6 flex max-w-lg flex-col items-center px-6 py-10 text-center sm:mt-10 sm:px-10">
      <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-fg-muted ring-1 ring-line">
        <Search weight="duotone" className="size-6" aria-hidden />
      </span>
      <h1 className="mt-5 text-title font-semibold tracking-[-0.025em] text-balance text-fg">We couldn’t find that page</h1>
      <p className="mt-2 max-w-sm text-body text-pretty text-fg-muted">
        It may have been removed, or the link isn’t quite right. Your sessions and reports are on your dashboard.
      </p>
      <div className="mt-7 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <Button asChild>
          <Link href="/dashboard">
            Go to dashboard
            <ArrowRight />
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/interview/new">Start a session</Link>
        </Button>
      </div>
    </Card>
  );
}
