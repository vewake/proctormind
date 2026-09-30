"use client";
import * as React from "react";
import Link from "next/link";
import { ArrowRight, InfinityIcon, SlidersHorizontal, Target } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { roleTitle } from "@/components/shell/role-chip";
import { useStartSession } from "@/components/interview/lobby/preparing";
import { ALL_KINDS, practiceHref } from "@/components/interview/lobby/setup-params";
import { practiceTopic, rolePreset, type PracticeTopic } from "@/lib/roles";
import type { CreateInterviewRequest, Language } from "@/lib/types";
import { useDashboardRole } from "./role-context";

/**
 * One-click practice: an adaptive mix for the current role, plus 2–3 topic shortcuts (the weakest topics when
 * there's history, else the role's first topics). Starts the session directly — no setup page.
 */
export function QuickPractice({ weakTopics, language }: { weakTopics: string[]; language: Language }) {
  const { role } = useDashboardRole();
  const { start, starting, overlay } = useStartSession();
  const [pending, setPending] = React.useState<string | null>(null);
  const title = roleTitle(role);

  const weak = weakTopics.map((id) => practiceTopic(id)).filter((t): t is PracticeTopic => t != null);
  const fromRole = rolePreset(role.roleId)
    .practiceTopics.map((id) => practiceTopic(id))
    .filter((t): t is PracticeTopic => t != null && !weak.includes(t));
  const shortcuts = [...weak, ...fromRole].slice(0, 3);
  const weakIds = new Set(weak.map((t) => t.id));

  const go = (topic: PracticeTopic | null) => {
    setPending(topic?.id ?? "mix");
    const body: CreateInterviewRequest = {
      mode: "practice",
      roleId: role.roleId,
      targetRole: title,
      language,
      practice: topic
        ? { difficulty: "adaptive", kinds: ALL_KINDS.filter((k) => topic.kinds.includes(k)), topics: [topic.id] }
        : { difficulty: "adaptive", kinds: [...ALL_KINDS], topics: [] },
    };
    void start(body).finally(() => setPending(null));
  };

  return (
    <>
    <Card className="relative flex flex-col overflow-hidden p-5 sm:p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-gradient-to-br from-accent/20 via-[#a855f7]/10 to-transparent blur-2xl"
      />
      <div className="relative flex items-center gap-3">
        <span className="inline-flex size-9 items-center justify-center rounded-xl bg-success-soft text-success-fg">
          <Target weight="duotone" className="size-5" aria-hidden />
        </span>
        <h2 id="quick-practice-title" className="text-body font-semibold text-fg">
          Quick practice
        </h2>
        <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-0.5 text-caption font-medium text-fg-muted">
          <InfinityIcon className="size-3.5" aria-hidden />
          Untimed
        </span>
      </div>

      <p className="relative mt-5 text-title-sm font-semibold tracking-[-0.02em] text-balance text-fg">
        An adaptive mix for {title}
      </p>
      <p className="relative mt-1 text-small text-pretty text-fg-muted">
        Questions adjust to how you&apos;re doing. Stop whenever you like — hints are there if you get stuck.
      </p>

      <div className="relative mt-5 flex flex-wrap items-center gap-2">
        <Button onClick={() => go(null)} loading={starting && pending === "mix"} disabled={starting}>
          Start practice
          {!(starting && pending === "mix") && <ArrowRight />}
        </Button>
        <Button asChild variant="ghost">
          <Link href={practiceHref({ roleId: role.roleId })}>
            <SlidersHorizontal />
            Customize
          </Link>
        </Button>
      </div>

      {shortcuts.length > 0 && (
        <div className="relative mt-6 border-t border-line pt-5">
          <p id="quick-topics" className="text-caption font-medium text-fg-muted">
            {weak.length ? "Or work on a weak spot" : "Or focus on one topic"}
          </p>
          <ul aria-labelledby="quick-topics" className="mt-2.5 flex flex-wrap gap-2">
            {shortcuts.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  disabled={starting}
                  onClick={() => go(t)}
                  className="group inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-line bg-surface pr-2.5 pl-3.5 text-small font-medium text-fg transition-[border-color,background,box-shadow] duration-150 hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {weakIds.has(t.id) && <span className="size-1.5 rounded-full bg-orange" aria-hidden />}
                  {t.label}
                  <span className="sr-only">{weakIds.has(t.id) ? " (weak spot)" : ""} — start practice</span>
                  <ArrowRight
                    className="size-3.5 text-fg-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-fg"
                    aria-hidden
                  />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
    {overlay}
    </>
  );
}
