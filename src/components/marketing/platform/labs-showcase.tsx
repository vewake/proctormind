import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, Browser, Database, Flask, TreeStructure, Wrench, type IconType } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Reveal } from "../reveal";
import { Container, SectionHeading } from "../section";
import { Well, appHref } from "./kit";
import { DiffVisual, NotebookVisual, PreviewVisual, SqlVisual, WhiteboardVisual } from "./labs-visuals";

interface Lab {
  href: string;
  title: string;
  body: string;
  icon: IconType;
  /** icon tile colours — the same as the in-app Labs page */
  tile: string;
  visual: React.ReactNode;
  /** bento placement: md is 2 columns, lg is 6 */
  span: string;
}

/** Icons, tiles and wording follow src/app/(app)/labs/page.tsx so the landing and the app agree. */
const LABS: Lab[] = [
  {
    href: "/labs/system-design",
    title: "System design",
    body: "Sketch the architecture on a whiteboard, note why you chose each piece, and get feedback at every stage.",
    icon: TreeStructure,
    tile: "bg-accent-soft text-accent",
    visual: <WhiteboardVisual />,
    span: "md:col-span-2 lg:col-span-4",
  },
  {
    href: "/labs/sql",
    title: "SQL",
    body: "Write queries against a real database and check your result against the expected one.",
    icon: Database,
    tile: "bg-success-soft text-success-fg",
    visual: <SqlVisual />,
    span: "lg:col-span-2",
  },
  {
    href: "/labs/debug",
    title: "Debugging & code review",
    body: "Find the bug hiding in code that looks fine, then review a change the way a teammate would.",
    icon: Wrench,
    tile: "bg-orange-soft text-orange-fg",
    visual: <DiffVisual />,
    span: "lg:col-span-2",
  },
  {
    href: "/labs/frontend",
    title: "Frontend build",
    body: "Build small UI components in HTML, CSS and JavaScript, with a live preview and tests that run as you go.",
    icon: Browser,
    tile: "bg-info-soft text-info-fg",
    visual: <PreviewVisual />,
    span: "lg:col-span-2",
  },
  {
    href: "/labs/notebook",
    title: "ML notebook",
    body: "Explore the data, fit a model and evaluate it, one checked step at a time.",
    icon: Flask,
    tile: "bg-warning-soft text-warning-fg",
    visual: <NotebookVisual />,
    span: "lg:col-span-2",
  },
];

/**
 * The five Labs as a bento grid (md+). On phones the same list becomes a swipeable row with the next card
 * peeking in, so five illustrated cards cost one card's height. `band` (default) sits the section on a
 * surface band like the old "How it works" / modes sections, to keep the page's light–dark rhythm.
 */
export function LabsShowcase({ signedIn, band = true }: { signedIn: boolean; band?: boolean }) {
  return (
    <section
      id="labs"
      aria-labelledby="labs-title"
      className={cn(
        "scroll-mt-20",
        band ? "border-y border-line bg-surface py-24 md:py-32" : "py-16 md:py-24",
      )}
    >
      <Container>
        <SectionHeading
          id="labs-title"
          eyebrow="Labs"
          title="Beyond the coding question."
          description="Real interviews also ask you to design systems, query data, debug and build. Labs let you practice each format on its own, with feedback as you go."
        />

        <Reveal className="mt-12 md:mt-16">
          <ul
            aria-label="Labs"
            className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pt-1 pb-4 sm:-mx-6 sm:scroll-px-6 sm:px-6 md:mx-0 md:grid md:snap-none md:grid-cols-2 md:gap-4 md:overflow-visible md:p-0 lg:grid-cols-6"
          >
            {LABS.map((lab) => (
              <li
                key={lab.href}
                className={cn("flex w-[86%] max-w-[22rem] shrink-0 snap-start md:w-auto md:max-w-none", lab.span)}
              >
                <LabTile lab={lab} href={appHref(signedIn, lab.href)} band={band} />
              </li>
            ))}
          </ul>
        </Reveal>
      </Container>
    </section>
  );
}

function LabTile({ lab, href, band }: { lab: Lab; href: string; band: boolean }) {
  const Icon = lab.icon;
  return (
    <Link
      href={href}
      className={cn(
        "group flex w-full flex-col rounded-3xl border border-line p-2 shadow-soft transition-[box-shadow,transform,border-color] duration-300 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift",
        band ? "bg-canvas" : "bg-surface",
      )}
    >
      <Well className="@container h-52 md:h-56">{lab.visual}</Well>
      <div className="flex flex-1 flex-col px-3 pt-4 pb-3 md:px-4 md:pt-5 md:pb-4">
        <div className="flex items-center gap-2.5">
          <span className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-lg", lab.tile)}>
            <Icon weight="duotone" className="size-4" aria-hidden />
          </span>
          <h3 className="min-w-0 flex-1 text-lead font-semibold tracking-[-0.02em]">{lab.title}</h3>
          <ArrowUpRight
            className="size-4 shrink-0 text-fg-subtle transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
            aria-hidden
          />
        </div>
        <p className="mt-2 text-body leading-relaxed text-pretty text-fg-muted">{lab.body}</p>
      </div>
    </Link>
  );
}
