import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Browser, Database, Flask, TreeStructure, Wrench, type IconType } from "@/components/icons";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Labs",
  description: "New question formats to try: system design, frontend builds, SQL, debugging and ML notebooks.",
};

interface LabCard {
  href: string;
  title: string;
  description: string;
  /** what the session is like, a few words */
  meta: string;
  icon: IconType;
  tile: string;
}

const LABS: LabCard[] = [
  {
    href: "/labs/system-design",
    title: "System design",
    description: "Sketch an architecture on a whiteboard, note your reasoning, and get feedback on every stage.",
    meta: "Whiteboard · stage-by-stage feedback",
    icon: TreeStructure,
    tile: "bg-accent-soft text-accent",
  },
  {
    href: "/labs/frontend",
    title: "Frontend build",
    description: "Build small UI components in HTML, CSS and JavaScript, with tests that run right in your browser.",
    meta: "Live preview · instant tests",
    icon: Browser,
    tile: "bg-info-soft text-info-fg",
  },
  {
    href: "/labs/sql",
    title: "SQL",
    description: "Write queries against a real database and check your results against the expected answer.",
    meta: "Real tables · real results",
    icon: Database,
    tile: "bg-success-soft text-success-fg",
  },
  {
    href: "/labs/debug",
    title: "Debug & code review",
    description: "Find the bug hiding in code that looks fine, then review a change the way a teammate would.",
    meta: "Find it · fix it · explain it",
    icon: Wrench,
    tile: "bg-orange-soft text-orange-fg",
  },
  {
    href: "/labs/notebook",
    title: "ML notebook",
    description: "Work through notebook-style machine-learning tasks: explore the data, fit a model, evaluate it.",
    meta: "Step by step · checked as you go",
    icon: Flask,
    tile: "bg-warning-soft text-warning-fg",
  },
];

export default function LabsPage() {
  return (
    <div className="flex flex-col gap-10">
      <header className="max-w-2xl">
        <p className="text-caption font-semibold tracking-[0.08em] text-accent uppercase">Labs</p>
        <h1 className="mt-2 text-display-sm font-semibold tracking-[-0.035em] text-balance text-fg sm:text-display">
          New ways to practise
        </h1>
        <p className="mt-3 text-body-lg text-pretty text-fg-muted">
          Formats you’ll meet in real interviews beyond coding questions. Try each one on its own here — they’re coming to
          interviews and practice sessions next.
        </p>
      </header>

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LABS.map((lab) => (
          <li key={lab.href}>
            <LabTile lab={lab} />
          </li>
        ))}
      </ul>

      <p className="text-small text-fg-subtle">
        Labs are practice: nothing you do here counts towards your interview reports.
      </p>
    </div>
  );
}

function LabTile({ lab }: { lab: LabCard }) {
  const Icon = lab.icon;
  return (
    <Link
      href={lab.href}
      className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-soft transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift focus-visible:-translate-y-0.5"
    >
      <div className="flex items-start justify-between gap-3">
        <span className={cn("inline-flex size-11 items-center justify-center rounded-xl", lab.tile)}>
          <Icon weight="duotone" className="size-[22px]" aria-hidden />
        </span>
        <span className="rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-micro font-semibold tracking-[0.04em] text-accent uppercase">
          New
        </span>
      </div>
      <h2 className="mt-4 text-body-lg font-semibold tracking-[-0.01em] text-fg">{lab.title}</h2>
      <p className="mt-1.5 flex-1 text-small text-pretty text-fg-muted">{lab.description}</p>
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-caption text-fg-subtle">{lab.meta}</span>
        <ArrowRight
          className="size-4 shrink-0 text-fg-subtle transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:text-fg"
          aria-hidden
        />
      </div>
    </Link>
  );
}
