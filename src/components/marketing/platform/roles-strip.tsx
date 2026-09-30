"use client";
import * as React from "react";
import Link from "next/link";
import { useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Brain,
  Browser,
  ChartBar,
  Cloud,
  CodeXml,
  Database,
  Globe,
  ShieldCheck,
  Smartphone,
  Stack,
  type IconType,
} from "@/components/icons";
import { KIND_META } from "@/components/interview/meta";
import { ROLE_PRESETS, practiceTopic, type RolePreset } from "@/lib/roles";
import { LANGUAGE_LABELS, type ItemKind, type RoleId } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Orb } from "../orb";
import { Reveal } from "../reveal";
import { Container, SectionHeading } from "../section";
import { appHref } from "./kit";

const ROLE_ICON: Record<RoleId, IconType> = {
  swe: CodeXml,
  frontend: Browser,
  backend: Stack,
  fullstack: Globe,
  ml: Brain,
  "data-scientist": ChartBar,
  "data-engineer": Database,
  devops: Cloud,
  mobile: Smartphone,
  security: ShieldCheck,
};

const KINDS: { kind: ItemKind; bar: string }[] = [
  { kind: "coding", bar: "bg-accent" },
  { kind: "mcq", bar: "bg-info" },
  { kind: "conceptual", bar: "bg-orange" },
];

const NUMBER_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Pick-your-role chips (a tablist: arrow keys / Home / End, selection follows focus) driving a preview of what
 * that role practises. All panels are stacked in one grid cell, so the card is always as tall as the tallest
 * role: switching never shifts the page.
 */
export function RolesStrip({ signedIn }: { signedIn: boolean }) {
  const [active, setActive] = React.useState<RoleId>(ROLE_PRESETS[0].id);
  const tabs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();
  const uid = React.useId();
  const tabId = (id: RoleId) => `${uid}-tab-${id}`;
  const panelId = (id: RoleId) => `${uid}-panel-${id}`;
  const count = NUMBER_WORDS[ROLE_PRESETS.length] ?? String(ROLE_PRESETS.length);

  const select = (i: number, focus: boolean) => {
    const p = ROLE_PRESETS[(i + ROLE_PRESETS.length) % ROLE_PRESETS.length];
    setActive(p.id);
    const el = tabs.current[ROLE_PRESETS.indexOf(p)];
    if (!el) return;
    if (focus) el.focus({ preventScroll: true });
    // the chip row scrolls sideways on phones: keep the chosen chip in view without moving the page
    el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduce ? "auto" : "smooth" });
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") select(i + 1, true);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") select(i - 1, true);
    else if (e.key === "Home") select(0, true);
    else if (e.key === "End") select(ROLE_PRESETS.length - 1, true);
    else return;
    e.preventDefault();
  };

  return (
    <section id="roles" aria-labelledby="roles-title" className="scroll-mt-20 py-16 md:py-24">
      <Container>
        <SectionHeading
          id="roles-title"
          eyebrow="Roles"
          title="Built for the job you want."
          description={`${count} roles, each with its own topics, question mix and interviewer. Switch whenever you like.`}
        />

        <Reveal className="mt-12 md:mt-14">
          <div
            role="tablist"
            aria-label="Roles"
            className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 [mask-image:linear-gradient(to_right,transparent,black_16px,black_calc(100%_-_32px),transparent)] sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0 sm:[mask-image:none]"
          >
            {ROLE_PRESETS.map((p, i) => {
              const Icon = ROLE_ICON[p.id];
              const on = p.id === active;
              return (
                <button
                  key={p.id}
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  id={tabId(p.id)}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls={panelId(p.id)}
                  tabIndex={on ? 0 : -1}
                  onClick={() => select(i, false)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  className={cn(
                    "inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-small font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    on
                      ? "border-accent/50 bg-accent-soft text-fg shadow-[0_0_0_1px_var(--accent)_inset]"
                      : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg",
                  )}
                >
                  <Icon weight={on ? "fill" : "regular"} className={cn("size-4", on && "text-accent")} aria-hidden />
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="mx-auto mt-6 grid max-w-5xl overflow-hidden rounded-3xl border border-line bg-surface shadow-soft md:mt-8">
            {ROLE_PRESETS.map((p) => {
              const on = p.id === active;
              return (
                <div
                  key={p.id}
                  id={panelId(p.id)}
                  role="tabpanel"
                  aria-labelledby={tabId(p.id)}
                  className={cn(
                    "[grid-area:1/1] transition-[opacity,visibility,translate] duration-300 ease-out",
                    on ? "visible translate-y-0 opacity-100" : "invisible translate-y-1 opacity-0",
                  )}
                >
                  <RolePanel preset={p} href={appHref(signedIn, `/interview/new?mode=practice&role=${p.id}`)} />
                </div>
              );
            })}
          </div>
        </Reveal>
      </Container>
    </section>
  );
}

function RolePanel({ preset: p, href }: { preset: RolePreset; href: string }) {
  const Icon = ROLE_ICON[p.id];
  const total = KINDS.reduce((n, k) => n + (p.itemMix[k.kind] ?? 0), 0) || 1;
  const mix = KINDS.map((k) => ({ ...k, pct: Math.round(((p.itemMix[k.kind] ?? 0) / total) * 100) })).filter(
    (k) => k.pct > 0,
  );
  const topics = p.practiceTopics
    .slice(0, 6)
    .map((id) => practiceTopic(id)?.label)
    .filter((l): l is string => !!l);
  const concepts = p.exampleConcepts.slice(0, 3);

  return (
    <div className="grid h-full md:grid-cols-2">
      <div className="flex flex-col p-6 md:border-r md:border-line md:p-8">
        <div className="flex items-center gap-3.5">
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Icon weight="duotone" className="size-[22px]" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="text-title-sm font-semibold tracking-[-0.025em]">{p.label}</h3>
            <p className="text-body text-pretty text-fg-muted">{p.blurb}</p>
          </div>
        </div>

        <div className="mt-6 flex items-start gap-3 rounded-2xl bg-surface-2/70 p-4 ring-1 ring-line">
          <Orb size={22} className="mt-0.5" />
          <p className="text-body text-pretty text-fg-muted">
            <span className="font-medium text-fg">Mira plays {p.persona.interviewer}</span>, focused on{" "}
            {p.persona.emphasis}.
          </p>
        </div>

        <div className="mt-6">
          <p className="text-caption font-medium text-fg-subtle">Question mix</p>
          <div className="mt-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {mix.map((m) => (
              <span key={m.kind} className={cn("h-full basis-0", m.bar)} style={{ flexGrow: m.pct }} />
            ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-caption text-fg-muted">
            {mix.map((m) => (
              <li key={m.kind} className="inline-flex items-center gap-1.5">
                <span className={cn("size-2 rounded-full", m.bar)} aria-hidden />
                {KIND_META[m.kind].label}
                <span className="font-medium text-fg tabular-nums">{m.pct}%</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex flex-col border-t border-line p-6 md:border-t-0 md:p-8">
        <p className="text-caption font-medium text-fg-subtle">Practice topics</p>
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {topics.map((t) => (
            <li key={t} className="rounded-full border border-line bg-canvas px-2.5 py-1 text-caption font-medium text-fg-muted">
              {t}
            </li>
          ))}
        </ul>

        <div className="hidden sm:block">
          <p className="mt-6 text-caption font-medium text-fg-subtle">Mira may also ask about</p>
          <ul className="mt-3 space-y-2">
            {concepts.map((c) => (
              <li key={c} className="flex items-start gap-2.5 text-body text-fg">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
                {capitalize(c)}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-5 md:mt-auto">
          <span className="text-caption text-fg-subtle">Codes in {LANGUAGE_LABELS[p.defaultLanguage]} by default</span>
          <Link href={href} className="group inline-flex items-center gap-1 text-body font-medium text-accent">
            Practice this role
            <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
      </div>
    </div>
  );
}
