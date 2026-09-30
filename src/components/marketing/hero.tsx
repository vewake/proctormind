import Link from "next/link";
import { ArrowRight, Check } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { HeroMock } from "./hero-mock";
import { Orb } from "./orb";
import { Reveal } from "./reveal";
import { Container } from "./section";

/** Soft animated mesh + grid that sits behind the nav and hero. */
export function HeroBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[1040px] overflow-hidden">
      <div className="mesh opacity-[0.55] dark:opacity-45" />
      <div className="absolute inset-0 bg-grid opacity-60 [mask-image:radial-gradient(ellipse_70%_55%_at_50%_0%,black,transparent_75%)]" />
      <div className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-b from-transparent to-canvas" />
    </div>
  );
}

const META = ["Free for practice", "Works with or without a mic", "Python, JavaScript, C++ and Java"];

export function Hero({ primaryHref, primaryLabel }: { primaryHref: string; primaryLabel: string }) {
  return (
    <section aria-labelledby="hero-title" className="relative pt-14 pb-16 md:pt-24 md:pb-24">
      <Container>
        <div className="mx-auto max-w-4xl text-center">
          <Reveal immediate y={10}>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 py-1 pr-3.5 pl-1.5 text-small font-medium text-fg shadow-soft backdrop-blur">
              <Orb size={18} />
              Voice-first assessment
            </span>
          </Reveal>

          <Reveal immediate delay={0.05}>
            <h1
              id="hero-title"
              className="mt-7 text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.045em] text-balance sm:text-6xl md:text-7xl"
            >
              The online assessment <span className="text-gradient">that listens.</span>
            </h1>
          </Reveal>

          <Reveal immediate delay={0.1}>
            <p className="mx-auto mt-6 max-w-2xl text-lead leading-relaxed text-pretty text-fg-muted sm:text-lg md:text-xl">
              Aptitude, CS fundamentals and real coding, with a voice interviewer who asks why, and a report on what
              you really understand.
            </p>
          </Reveal>

          <Reveal immediate delay={0.15}>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild variant="contrast" size="lg" className="w-full sm:w-auto">
                <Link href={primaryHref}>
                  {primaryLabel}
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg" className="w-full sm:w-auto">
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
          </Reveal>

          <Reveal immediate delay={0.2}>
            <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-small text-fg-muted">
              {META.map((m) => (
                <li key={m} className="inline-flex items-center gap-1.5">
                  <Check weight="bold" className="size-3.5 text-accent" aria-hidden />
                  {m}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>

        <Reveal immediate delay={0.3} y={48} className="mx-auto mt-16 max-w-6xl md:mt-20">
          <HeroMock />
        </Reveal>
      </Container>
    </section>
  );
}
