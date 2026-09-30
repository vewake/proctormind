import * as React from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { TodayPlanCard } from "@/components/prep/today-card";
import { DailyChallengeCard } from "@/components/progress/daily-challenge-card";
import { firstName } from "@/lib/utils";
import type { DashboardData } from "@/server/report/dashboard";
import { QuickPractice } from "./quick-practice";
import { DashboardRoleChip, DashboardRoleProvider } from "./role-context";
import { ActiveBanner, EmptyHistory, MockInterviews, NextUp, RecentSessions, SectionTitle, StatStrip } from "./sections";
import { TrendChart, type TrendPoint } from "./trend-chart";
import { UsageMeter } from "@/components/usage/usage-meter";
import type { UsageView } from "@/server/usage/types";

export interface DashboardViewProps {
  user: { name: string };
  data: DashboardData;
  trend: TrendPoint[];
  /** today's remaining allowances (server-rendered) */
  usage?: UsageView | null;
}

/**
 * The dashboard body (server component; the page loads the data). Order: greeting + role → anything in
 * progress → quick practice / next up → today's plan → numbers → mock formats → history.
 */
export function DashboardView({ user, data, trend, usage }: DashboardViewProps) {
  const hasSessions = data.sessions.length > 0;
  const showTrend = trend.length >= 2;
  const { targetRole, roleId, hasResume, preferredLanguage } = data.profile;

  return (
    <DashboardRoleProvider initial={{ roleId, targetRole }}>
      <div className="pm-viz flex flex-col gap-10 sm:gap-12">
        <header>
          <PageTitle>Hi, {firstName(user.name)}.</PageTitle>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-body text-fg-muted">
            <span>Practicing as</span>
            <DashboardRoleChip />
            {!hasResume && (
              <>
                <span aria-hidden className="text-fg-subtle">
                  ·
                </span>
                <Link href="/profile" className="font-medium text-accent underline-offset-4 hover:underline">
                  Add your resume
                </Link>
              </>
            )}
          </div>
        </header>

        <ActiveBanner active={data.active} />

        <DailyChallengeCard />

        <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <QuickPractice weakTopics={data.weakPracticeTopics} language={preferredLanguage} />
          {data.nextUp ? <NextUp nextUp={data.nextUp} /> : <MockInterviews variant="card" />}
        </div>

        <TodayPlanCard />

        <UsageMeter initial={usage} columns />

        {hasSessions && <StatStrip data={data} />}

        {data.nextUp && <MockInterviews />}

        {hasSessions ? (
          <div className={showTrend ? "grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-6" : undefined}>
            <RecentSessions sessions={data.sessions} profileRoleId={roleId} />
            {showTrend && (
              <section aria-labelledby="progress-title">
                <SectionTitle id="progress-title">Progress</SectionTitle>
                <Card className="p-4 sm:p-5">
                  <TrendChart data={trend} height={200} />
                </Card>
              </section>
            )}
          </div>
        ) : (
          <EmptyHistory />
        )}
      </div>
    </DashboardRoleProvider>
  );
}
