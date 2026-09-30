import * as React from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Check, Mic, Target, TrendingUp, type IconType } from "@/components/icons";
import { MODE_META } from "@/components/interview/meta";
import { INTERVIEW_MODES, type InterviewMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Reveal } from "../reveal";
import { Container, SectionHeading } from "../section";
import { InterviewVignette, ImproveVignette, PlanVignette, PracticeVignette } from "./journey-vignettes";
import { Well, appHref } from "./kit";

/** The timed mock formats, in MODE_META order (so a new format shows up here automatically). */
const MOCK_MODES = (Object.keys(MODE_META) as InterviewMode[]).filter((m) => MODE_META[m].timed);

interface Stage {
  step: string;
  icon: IconType;
  tone: string;
  title: string;
  body: string;
  points: string[];
  vignette: React.ReactNode;
  /** extra content under the points (the mock format list) */
  extra?: React.ReactNode;
  /** `anchor` = an in-page link (#report) rather than a route */
  cta?: { label: string; href: string; anchor?: boolean };
}

/**
 * "Plan → Practice → Interview → Improve": the whole product as one storyline. Replaces the old four-step
 * "How it works" (pass id="how-it-works" so the hero and nav anchors keep working) and the mode cards (the
 * Interview stage links straight into each timed format).
 */
export function PlatformJourney({ signedIn, id = "journey" }: { signedIn: boolean; id?: string }) {
  const stages: Stage[] = [
    {
      step: "Plan",
      icon: CalendarDays,
      tone: "bg-accent-soft text-accent",
      title: "Know what to do each day",
      body: "Tell us the role and the date. You get a day-by-day plan and an honest read on whether you’re on track.",
      points: [
        "A plan that fits the time you have",
        "A readiness forecast for interview day",
        "Missed questions come back for review",
      ],
      vignette: <PlanVignette />,
      cta: { label: "Make a plan", href: appHref(signedIn, "/plan") },
    },
    {
      step: "Practice",
      icon: Target,
      tone: "bg-success-soft text-success-fg",
      title: "Build skill without a clock",
      body: "Untimed sessions at your level. Pick the difficulty and topics, or let the questions adapt as you go.",
      points: [
        "Hints one at a time, then a worked solution",
        "Feedback after every answer",
        "Labs for system design, SQL, debugging and more",
      ],
      vignette: <PracticeVignette />,
      cta: { label: "Start practicing", href: appHref(signedIn, "/interview/new?mode=practice") },
    },
    {
      step: "Interview",
      icon: Mic,
      tone: "bg-info-soft text-info-fg",
      title: "Rehearse the real round",
      body: "Timed mock interviews with Mira, a voice interviewer who asks you to explain, follows up and pushes back.",
      points: ["A virtual onsite: several rounds, then a panel debrief", "A story bank for behavioral answers"],
      vignette: <InterviewVignette />,
      extra: <MockFormats signedIn={signedIn} />,
    },
    {
      step: "Improve",
      icon: TrendingUp,
      tone: "bg-orange-soft text-orange-fg",
      title: "Learn from every session",
      body: "A report on what you understand, not just what passed, and a walkthrough for every mistake.",
      points: [
        "Scores for code, explanation and delivery",
        "Step-by-step explainers for missed questions",
        "Weak topics flow back into your plan",
      ],
      vignette: <ImproveVignette />,
      cta: { label: "See an example report", href: "#report", anchor: true },
    },
  ];

  return (
    <section
      id={id}
      aria-labelledby="journey-title"
      className="relative scroll-mt-20 border-y border-line bg-surface py-24 md:py-32"
    >
      <Container>
        <SectionHeading
          id="journey-title"
          eyebrow="How it works"
          title="Plan. Practice. Interview. Improve."
          description="Everything between today and your interview, in one place. Each step feeds the next, so your practice adds up."
        />

        <ol className="mt-14 grid gap-4 md:mt-16 md:grid-cols-2">
          {stages.map((s, i) => (
            <Reveal as="li" key={s.step} delay={(i % 2) * 0.07} className="flex">
              <StageCard stage={s} index={i} />
            </Reveal>
          ))}
        </ol>
      </Container>
    </section>
  );
}

function StageCard({ stage: s, index }: { stage: Stage; index: number }) {
  const Icon = s.icon;
  return (
    <article className="flex w-full flex-col overflow-hidden rounded-3xl border border-line bg-canvas p-2 shadow-soft">
      <Well className="h-60">{s.vignette}</Well>

      <div className="flex flex-1 flex-col px-4 pt-5 pb-4 md:px-5 md:pb-5">
        <p className="flex items-center gap-2 text-small font-semibold">
          <span className={cn("inline-flex size-6 items-center justify-center rounded-lg", s.tone)}>
            <Icon weight="bold" className="size-3.5" aria-hidden />
          </span>
          <span className="font-mono text-caption text-fg-subtle tabular-nums">0{index + 1}</span>
          <span className="text-fg">{s.step}</span>
        </p>
        <h3 className="mt-4 text-title-sm font-semibold tracking-[-0.025em] text-balance">{s.title}</h3>
        <p className="mt-2 text-body leading-relaxed text-pretty text-fg-muted">{s.body}</p>

        {s.extra}

        <ul className="mt-5 space-y-2 border-t border-line pt-5">
          {s.points.map((p) => (
            <li key={p} className="flex items-start gap-2.5 text-body text-fg">
              <Check weight="bold" className="mt-1 size-3.5 shrink-0 text-accent" aria-hidden />
              {p}
            </li>
          ))}
        </ul>

        {s.cta && (
          <div className="mt-auto pt-6">
            {s.cta.anchor ? (
              <a href={s.cta.href} className="group inline-flex items-center gap-1 text-body font-medium text-accent">
                {s.cta.label}
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden
                />
              </a>
            ) : (
              <Link href={s.cta.href} className="group inline-flex items-center gap-1 text-body font-medium text-accent">
                {s.cta.label}
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

/** The timed formats as a compact link list (what the old mode cards did, in a fraction of the height). */
function MockFormats({ signedIn }: { signedIn: boolean }) {
  return (
    <ul aria-label="Mock interview formats" className="-mx-2 mt-4 grid gap-0.5">
      {MOCK_MODES.map((m) => {
        const meta = MODE_META[m];
        const Icon = meta.icon;
        return (
          <li key={m}>
            <Link
              href={appHref(signedIn, `/interview/new?mode=${m}`)}
              className="group flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface-2"
            >
              <span className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-lg", meta.tile)}>
                <Icon weight="duotone" className="size-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 truncate text-body text-fg">{meta.short}</span>
              {meta.voiceOnly && (
                <span className="hidden rounded-full border border-line px-2 py-px text-micro text-fg-subtle sm:inline">
                  Voice only
                </span>
              )}
              <span className="text-caption text-fg-subtle tabular-nums">{INTERVIEW_MODES[m].defaultDurationMin} min</span>
              <ArrowRight
                className="size-3.5 shrink-0 text-fg-subtle transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:text-fg"
                aria-hidden
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
