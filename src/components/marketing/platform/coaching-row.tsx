import * as React from "react";
import { FileUser, Fire, Mic, Play, ShareNetwork, type IconType } from "@/components/icons";
import { Kbd } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import { Reveal } from "../reveal";
import { Container, SectionHeading } from "../section";
import { DrillsVisual, ReplayVisual, ResumeCoachVisual, ShareVisual, StreakVisual } from "./coaching-visuals";
import { Well } from "./kit";

interface Tool {
  title: string;
  body: string;
  icon: IconType;
  tile: string;
  visual: React.ReactNode;
  /** md+ is a 6-column grid: three cards of 2, then two of 3 */
  span: string;
}

const TOOLS: Tool[] = [
  {
    title: "Pitch & re-record drills",
    body: "Rehearse “Tell me about yourself” against a 60 or 90 second target, or re-record a past answer and compare takes.",
    icon: Mic,
    tile: "bg-accent-soft text-accent",
    visual: <DrillsVisual />,
    span: "md:col-span-2",
  },
  {
    title: "Session replay",
    body: "Scrub through any session with your code and the conversation in sync, and jump to the moments that mattered.",
    icon: Play,
    tile: "bg-info-soft text-info-fg",
    visual: <ReplayVisual />,
    span: "md:col-span-2",
  },
  {
    title: "Resume coach",
    body: "Sharper rewrites for each line of your resume, plus the questions an interviewer is likely to ask about it.",
    icon: FileUser,
    tile: "bg-orange-soft text-orange-fg",
    visual: <ResumeCoachVisual />,
    span: "md:col-span-2",
  },
  {
    title: "Shareable reports",
    body: "Send a mentor a read-only link. You choose what it shows, and you can turn it off any time.",
    icon: ShareNetwork,
    tile: "bg-success-soft text-success-fg",
    visual: <ShareVisual />,
    span: "md:col-span-3",
  },
  {
    title: "Streaks & progress",
    body: "A daily challenge for your role, a streak to keep, and a weekly recap of what improved.",
    icon: Fire,
    tile: "bg-warning-soft text-warning-fg",
    visual: <StreakVisual />,
    span: "md:col-span-3",
  },
];

/**
 * The smaller tools around the sessions. md+: compact illustrated cards (3 + 2). Phones: one hairline list,
 * no illustrations, so five tools cost about one screen.
 */
export function CoachingRow() {
  return (
    <section id="coaching" aria-labelledby="coaching-title" className="scroll-mt-20 py-16 md:py-24">
      <Container>
        <SectionHeading
          id="coaching-title"
          eyebrow="Coaching"
          title="The work between interviews."
          description="Focused tools for the habits that make interviews go well: a sharp introduction, clear answers and steady practice."
        />

        <ul className="mt-12 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface shadow-soft md:mt-16 md:grid md:grid-cols-6 md:gap-4 md:divide-y-0 md:overflow-visible md:rounded-none md:border-0 md:bg-transparent md:shadow-none">
          {TOOLS.map((t, i) => {
            const Icon = t.icon;
            return (
              <Reveal as="li" key={t.title} delay={(i % 3) * 0.05} className={cn("flex", t.span)}>
                <div className="flex w-full items-start gap-4 p-5 md:flex-col md:items-stretch md:gap-0 md:rounded-3xl md:border md:border-line md:bg-surface md:p-2 md:shadow-soft md:transition-shadow md:duration-300 md:hover:shadow-lift">
                  <Well className="hidden h-36 md:block">{t.visual}</Well>
                  <span
                    className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-xl md:hidden", t.tile)}
                  >
                    <Icon weight="duotone" className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 md:px-3 md:pt-4 md:pb-3">
                    <h3 className="flex items-center gap-2 text-body-lg font-semibold tracking-[-0.01em]">
                      <span
                        className={cn("hidden size-6 shrink-0 items-center justify-center rounded-lg md:inline-flex", t.tile)}
                      >
                        <Icon weight="bold" className="size-3.5" aria-hidden />
                      </span>
                      {t.title}
                    </h3>
                    <p className="mt-1.5 text-body leading-relaxed text-pretty text-fg-muted">{t.body}</p>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </ul>

        <Reveal className="mt-8 text-center">
          <p className="text-body text-pretty text-fg-muted">
            Plus saved questions with your own notes, and a command menu (<Kbd>⌘K</Kbd> or <Kbd>Ctrl K</Kbd>) that gets
            you anywhere fast.
          </p>
        </Reveal>
      </Container>
    </section>
  );
}
