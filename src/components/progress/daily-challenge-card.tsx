import "server-only";
import "./progress.css";
import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { getCurrentUser } from "@/server/auth";
import { getToday, userPrefs } from "@/server/progress";
import { ChallengeBody, GoalLine, StreakFigure, WeekDots } from "./today";
import { TimeZoneSync } from "./tz-sync";

/**
 * Dashboard card: today's challenge for the profile's role, the current streak and this week's goal.
 * Server component, no props — it reads the signed-in user. Renders nothing when signed out or on error.
 */
export async function DailyChallengeCard() {
  const user = await getCurrentUser();
  if (!user) return null;
  let view: ReturnType<typeof getToday>;
  try {
    view = getToday(user.id, await userPrefs());
  } catch (err) {
    console.error("[progress] daily challenge card failed:", err);
    return null;
  }
  return (
    <section aria-label="Today's challenge and streak">
      <TimeZoneSync />
      <Card className="relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden opacity-[0.12] [mask-image:radial-gradient(55%_90%_at_0%_0%,black,transparent)] dark:opacity-[0.18]"
          aria-hidden
        >
          <div className="mesh" />
        </div>
        <div className="relative grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:gap-8">
          <ChallengeBody challenge={view.challenge} compact />
          <div className="flex flex-col gap-5 border-t border-line pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-8">
            <StreakFigure habit={view.habit} size="sm" />
            <WeekDots week={view.habit.goal.week} />
            <GoalLine habit={view.habit} />
          </div>
        </div>
        <Link
          href="/progress"
          className="relative flex items-center justify-between gap-2 border-t border-line px-5 py-3 text-small font-medium text-fg-muted transition-colors hover:bg-surface-2/60 hover:text-fg sm:px-6"
        >
          See your progress
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      </Card>
    </section>
  );
}
