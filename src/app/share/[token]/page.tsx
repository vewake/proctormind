import "@/components/progress/progress.css";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StatusPage } from "@/components/shell/status-page";
import { SharedReport } from "@/components/progress/shared-report-view";
import { CLIENT_IP_HEADER } from "@/server/ratelimit";
import { allowShareView, openSharedReport } from "@/server/progress/share";

/**
 * /share/<token> — public, read-only report shared by its owner. Outside the app shell and the auth proxy.
 * Never indexed; no referrer leaves the page (the token is in the URL). Unknown, expired or revoked links
 * get the same friendly 404.
 */
export const metadata: Metadata = {
  title: "Shared report",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ip = (await headers()).get(CLIENT_IP_HEADER);
  if (!allowShareView(ip)) {
    return (
      <StatusPage
        code="429"
        title="One moment, please."
        description="This link has been opened a lot in a short time. Wait a few seconds and refresh the page."
        actions={
          <Button asChild variant="secondary" size="lg" className="w-full sm:w-auto">
            <Link href="/">Go to ProctorMind</Link>
          </Button>
        }
      />
    );
  }
  const view = openSharedReport(token, { countView: true });
  if (!view) notFound();
  return <SharedReport view={view} />;
}
