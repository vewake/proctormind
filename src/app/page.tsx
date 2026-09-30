import { getCurrentUser } from "@/server/auth";
import { Features } from "@/components/marketing/features";
import { FinalCta } from "@/components/marketing/final-cta";
import { Hero, HeroBackdrop } from "@/components/marketing/hero";
import { CoachingRow, LabsShowcase, PlatformFaq, PlatformJourney, RolesStrip } from "@/components/marketing/platform";
import { Problem } from "@/components/marketing/problem";
import { ReportPreview } from "@/components/marketing/report-preview";
import { MotionProvider } from "@/components/marketing/reveal";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";

export default async function LandingPage() {
  const user = await getCurrentUser();
  const signedIn = !!user;
  const appHref = user?.onboarded ? "/dashboard" : "/onboarding";
  const appLabel = user?.onboarded ? "Open dashboard" : "Finish setup";
  const primaryHref = signedIn ? appHref : "/signup";
  const primaryLabel = signedIn ? appLabel : "Start practicing free";

  return (
    <MotionProvider>
      <div className="relative isolate flex min-h-dvh flex-col overflow-x-clip">
        <a
          href="#main"
          className="sr-only z-[60] rounded-full bg-fg px-4 py-2 text-sm text-canvas focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to content
        </a>
        <HeroBackdrop />
        <SiteNav account={{ signedIn, appHref, appLabel }} />
        <main id="main" className="flex-1">
          <Hero primaryHref={primaryHref} primaryLabel={primaryLabel} />
          <Problem />
          <PlatformJourney id="how-it-works" signedIn={signedIn} />
          <Features />
          <ReportPreview />
          <RolesStrip signedIn={signedIn} />
          <LabsShowcase signedIn={signedIn} />
          <CoachingRow />
          <PlatformFaq />
          <FinalCta primaryHref={primaryHref} primaryLabel={primaryLabel} signedIn={signedIn} />
        </main>
        <SiteFooter signedIn={signedIn} />
      </div>
    </MotionProvider>
  );
}
