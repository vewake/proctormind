import * as React from "react";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-title";
import { CalendarDays, RotateCcw, Target, TrendingUp } from "@/components/icons";
import type { RoleId } from "@/lib/types";
import { PlanForm } from "./plan-form";

const STEPS = [
  { icon: Target, title: "Aimed at your weak spots", body: "Each day targets the focus topics where you're least ready, at the right difficulty." },
  { icon: RotateCcw, title: "Mistakes come back", body: "Missed questions return a day later, then a few days after — until they stick." },
  { icon: CalendarDays, title: "Mocks on a rhythm", body: "A weekly mock interview, a behavioral story, and a full onsite rehearsal before the date." },
  { icon: TrendingUp, title: "An honest forecast", body: "See when you'll be ready at your pace — and what it takes to be ready by the date." },
];

/** First visit: explain the plan and collect the goal. */
export function PlanSetup({ defaults, dueReviews }: { defaults: { roleId: RoleId; targetRole: string }; dueReviews: number }) {
  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow="Prep plan"
        title="Plan your prep"
        description="Tell us what you're preparing for and how much time you have. We'll turn it into a day-by-day plan that adapts as you practise."
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Card className="p-6 sm:p-7">
          <PlanForm defaults={defaults} />
        </Card>
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-5 px-1">
            {STEPS.map((s) => (
              <li key={s.title} className="flex gap-3.5">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <s.icon className="size-4.5" aria-hidden />
                </span>
                <div>
                  <p className="text-body font-medium text-fg">{s.title}</p>
                  <p className="mt-0.5 text-small text-pretty text-fg-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ul>
          {dueReviews > 0 && (
            <p className="rounded-2xl bg-surface-2 px-4 py-3 text-small text-fg-muted">
              You already have <span className="font-medium text-fg">{dueReviews}</span> missed question{dueReviews === 1 ? "" : "s"} waiting for review — {dueReviews === 1 ? "it" : "they"}&rsquo;ll be in your plan.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
