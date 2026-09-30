import Link from "next/link";
import { ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Orb } from "./orb";
import { Reveal } from "./reveal";
import { Container } from "./section";

export function FinalCta({
  primaryHref,
  primaryLabel,
  signedIn,
}: {
  primaryHref: string;
  primaryLabel: string;
  signedIn: boolean;
}) {
  return (
    <section aria-labelledby="cta-title" className="pb-24 md:pb-32">
      <Container>
        <Reveal>
          <div className="relative isolate overflow-hidden rounded-[32px] bg-[#0a0a12] px-6 py-20 text-center text-white shadow-float ring-1 ring-white/10 sm:px-12 md:py-28">
            <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden">
              <div className="mesh opacity-80" />
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_20%,#0a0a12_85%)]" />
            </div>
            <div className="mx-auto flex max-w-2xl flex-col items-center">
              <Orb size={56} active />
              <h2
                id="cta-title"
                className="mt-8 text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-5xl md:text-6xl"
              >
                Your next interview will ask why.
              </h2>
              <p className="mt-5 max-w-xl text-lead leading-relaxed text-white/70 md:text-lg">
                Practice with one that already does. Your first report is one session away.
              </p>
              <div className="mt-10 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
                <Button
                  asChild
                  size="lg"
                  className="w-full bg-white text-[#0b0b12] shadow-none hover:bg-white/90 sm:w-auto"
                >
                  <Link href={primaryHref}>
                    {primaryLabel}
                    <ArrowRight />
                  </Link>
                </Button>
                {!signedIn && (
                  <Button
                    asChild
                    size="lg"
                    variant="outline"
                    className="w-full border-white/20 text-white hover:bg-white/10 sm:w-auto"
                  >
                    <Link href="/login">Sign in</Link>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
