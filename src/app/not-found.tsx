import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { StatusPage } from "@/components/shell/status-page";
import { getCurrentUser } from "@/server/auth";

export const metadata: Metadata = { title: "Page not found" };

/** Unmatched URLs (and notFound() outside the app shell). Signed-in users are sent back to their dashboard. */
export default async function NotFound() {
  const user = await getCurrentUser().catch(() => null);
  const home = user ? (user.onboarded ? "/dashboard" : "/onboarding") : null;

  return (
    <StatusPage
      code="404"
      title="We couldn’t find that page."
      description="The link may be broken, or the page may have moved. Head back and pick up where you left off."
      actions={
        home ? (
          <>
            <Button asChild variant="contrast" size="lg" className="w-full sm:w-auto">
              <Link href={home}>
                {user?.onboarded ? "Go to dashboard" : "Finish setup"}
                <ArrowRight />
              </Link>
            </Button>
            <Button asChild variant="secondary" size="lg" className="w-full sm:w-auto">
              <Link href="/">Back to home</Link>
            </Button>
          </>
        ) : (
          <>
            <Button asChild variant="contrast" size="lg" className="w-full sm:w-auto">
              <Link href="/">
                <ArrowLeft />
                Back to home
              </Link>
            </Button>
            <Button asChild variant="secondary" size="lg" className="w-full sm:w-auto">
              <Link href="/login">Sign in</Link>
            </Button>
          </>
        )
      }
    />
  );
}
