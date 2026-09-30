"use client";
import * as React from "react";
import { toast } from "sonner";
import {
  AudioLines,
  CircleCheck,
  CircleX,
  RefreshCw,
  Sparkles,
  SquareTerminal,
  TriangleAlert,
  type IconType,
} from "@/components/icons";
import { MODE_META } from "@/components/interview/meta";
import { TimeZoneSync } from "@/components/progress/tz-sync";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-title";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import { rolePreset } from "@/lib/roles";
import { cn } from "@/lib/utils";
import type { AdminBreakdownRow, AdminLimit, AdminPeriod, AdminStats } from "@/server/usage/types";
import { capitalize, resetPhrase } from "../format";
import { Legend, SESSION_SERIES, SessionsChart, SignupsChart, VIZ_REST } from "./admin-charts";

/**
 * The owner dashboard (/admin). Server-rendered numbers, refreshed in place with GET /api/admin/stats (the old
 * frame stays up, dimmed, while it loads). One period control scopes everything below it. Times are formatted
 * in the stats' own time zone so the server and browser renders agree.
 */

type PeriodKey = "d7" | "d30";

const nf = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function num(n: number): string {
  return Math.abs(n) >= 100_000 ? compact.format(n) : nf.format(n);
}

function timeIn(iso: string, tz: string, withDay = false): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
      ...(withDay ? { month: "short", day: "numeric" } : {}),
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

function SectionTitle({ id, children, aside }: { id: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 id={id} className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
        {children}
      </h2>
      {aside && <span className="text-caption text-fg-subtle">{aside}</span>}
    </div>
  );
}

// ───────────────────────────── system ─────────────────────────────

function SystemItem({
  icon: Icon,
  label,
  status,
  detail,
}: {
  icon: IconType;
  label: string;
  status: { tone: "success" | "warning" | "danger" | "neutral"; text: string };
  detail: string;
}) {
  const StatusIcon = status.tone === "success" ? CircleCheck : status.tone === "neutral" ? CircleX : TriangleAlert;
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted">
        <Icon weight="duotone" className="size-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-small font-medium text-fg">{label}</span>
          <Badge tone={status.tone}>
            <StatusIcon weight="bold" aria-hidden />
            {status.text}
          </Badge>
        </div>
        <p className="mt-0.5 text-caption break-words text-fg-muted">{detail}</p>
      </div>
    </div>
  );
}

function SystemCard({ system }: { system: AdminStats["system"] }) {
  const runner =
    system.runner === "docker"
      ? { tone: "success" as const, text: "Sandboxed" }
      : system.runner === "local"
        ? { tone: "warning" as const, text: "Not sandboxed" }
        : { tone: "danger" as const, text: "Unavailable" };
  return (
    <Card className="grid gap-5 p-5 sm:grid-cols-3 sm:gap-4">
      <SystemItem
        icon={Sparkles}
        label="Question writing"
        status={system.llm ? { tone: "success", text: "On" } : { tone: "neutral", text: "Off" }}
        detail={system.llm ? `Model: ${system.model}` : "Hand-picked questions and simple feedback only"}
      />
      <SystemItem
        icon={AudioLines}
        label="Cloud voice"
        status={system.voice ? { tone: "success", text: "On" } : { tone: "neutral", text: "Off" }}
        detail={system.voice ? "Mira's voice and listening run in the cloud" : "The browser's built-in voice is used"}
      />
      <SystemItem icon={SquareTerminal} label="Code runner" status={runner} detail={capitalize(system.runnerDetail)} />
    </Card>
  );
}

// ───────────────────────────── today's limits ─────────────────────────────

/** Severity of a cap: fill + same-ramp track, plus an icon and words from 75 % up. */
function severity(share: number): { fill: string; track: string; label: string | null; text: string } {
  if (share >= 1) return { fill: "bg-danger", track: "bg-danger-soft", label: "At the cap", text: "text-danger-fg" };
  if (share >= 0.9) return { fill: "bg-danger", track: "bg-danger-soft", label: "Nearly at the cap", text: "text-danger-fg" };
  if (share >= 0.75) return { fill: "bg-warning", track: "bg-warning-soft", label: "Getting close", text: "text-warning-fg" };
  return { fill: "bg-accent", track: "bg-accent-soft", label: null, text: "" };
}

function LimitCard({ limit, now }: { limit: AdminLimit; now: string }) {
  const share = limit.limit > 0 ? limit.used / limit.limit : 0;
  const sev = severity(share);
  const main = limit.approx ?? { used: limit.used, limit: limit.limit, unit: limit.unit };
  const reset = resetPhrase(limit.resetsAt, now);
  const pct = Math.round(Math.min(1, share) * 100);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-small font-medium text-fg-muted">{limit.label}</h3>
        {sev.label && (
          <span className={cn("inline-flex shrink-0 items-center gap-1 text-caption font-medium", sev.text)}>
            <TriangleAlert weight="bold" className="size-3.5" aria-hidden />
            {sev.label}
          </span>
        )}
      </div>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        <span className="text-title font-semibold tracking-[-0.03em] text-fg">
          {limit.approx ? "~" : ""}
          {num(main.used)}
        </span>
        <span className="text-caption text-fg-subtle">
          of {num(main.limit)} {main.unit}
        </span>
      </p>
      <div
        role="meter"
        aria-label={`${limit.label}: used today`}
        aria-valuemin={0}
        aria-valuemax={limit.limit}
        aria-valuenow={Math.min(limit.used, limit.limit)}
        aria-valuetext={`${pct}% used`}
        className={cn("h-1.5 w-full overflow-hidden rounded-full", sev.track)}
      >
        <div className={cn("h-full rounded-full transition-[width] duration-500", sev.fill)} style={{ width: `${pct}%` }} />
      </div>
      <div className="flex flex-col gap-0.5 text-caption text-fg-muted">
        <span>
          {limit.used === 0 && !limit.resetsAt ? "Nothing used yet today" : `${pct}% used`}
          {reset && ` · ${reset}`}
        </span>
        {limit.approx && (
          <span className="text-fg-subtle">
            {num(limit.used)} of {num(limit.limit)} {limit.unit}
          </span>
        )}
        {limit.atPersonalCap > 0 && (
          <span>
            {limit.atPersonalCap} {limit.atPersonalCap === 1 ? "person has" : "people have"} used their own daily allowance
          </span>
        )}
      </div>
    </div>
  );
}

// ───────────────────────────── period stats ─────────────────────────────

function Stat({ label, value, unit, detail }: { label: string; value: React.ReactNode; unit?: string; detail?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-2xl border border-line bg-surface p-4 shadow-soft">
      <dt className="text-caption font-medium text-fg-muted">{label}</dt>
      <dd className="flex min-w-0 items-baseline gap-1">
        <span className="truncate text-title font-semibold tracking-[-0.03em] text-fg">{value}</span>
        {unit && <span className="text-caption text-fg-subtle">{unit}</span>}
      </dd>
      {detail && <dd className="truncate text-caption text-fg-subtle">{detail}</dd>}
    </div>
  );
}

function StatGrid({ period, users }: { period: AdminPeriod; users: AdminStats["users"] }) {
  const rate = period.started ? Math.round((period.completed / period.started) * 100) : null;
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="New sign-ups" value={num(period.signups)} detail={`${num(users.today)} today · ${num(users.total)} in all`} />
      <Stat
        label="Sessions started"
        value={num(period.started)}
        detail={period.endedEarly ? `${num(period.endedEarly)} ended early` : "None ended early"}
      />
      <Stat label="Completed" value={num(period.completed)} detail={rate == null ? "No sessions yet" : `${rate}% of started`} />
      <Stat
        label="Average length"
        value={period.avgSessionMin == null ? "—" : Math.round(period.avgSessionMin)}
        unit={period.avgSessionMin == null ? undefined : "min"}
        detail="Completed sessions"
      />
      <Stat label="Reports" value={num(period.reports)} detail="Generated" />
      <Stat label="Practice questions" value={num(period.practiceServed)} detail="Served in practice" />
      <Stat label="All questions" value={num(period.questionsServed)} detail="Served in every format" />
      <Stat label="Share links" value={num(period.shares)} detail="Created" />
    </dl>
  );
}

/** Horizontal bars (sessions started), split like the chart: completed in the accent, the rest in grey. */
function Breakdown<K extends string>({
  id,
  title,
  rows,
  labelOf,
}: {
  id: string;
  title: string;
  rows: AdminBreakdownRow<K>[];
  labelOf: (key: K) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.started));
  return (
    <Card className="p-5" aria-labelledby={id} role="region">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={id} className="text-body font-semibold text-fg">
          {title}
        </h3>
        {rows.length > 0 && <Legend items={SESSION_SERIES} />}
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-small text-fg-muted">No sessions in this period.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3.5">
          {rows.map((r) => {
            const open = r.started - r.completed;
            return (
              <li key={r.key}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-small text-fg">{labelOf(r.key)}</span>
                  <span className="shrink-0 text-caption text-fg-muted tabular-nums">
                    <span className="text-small font-semibold text-fg">{num(r.started)}</span> · {num(r.completed)} completed
                  </span>
                </div>
                <div className="mt-1.5 flex h-1.5 gap-0.5" style={{ width: `${(r.started / max) * 100}%` }} aria-hidden>
                  {r.completed > 0 && (
                    <span className="h-full rounded-full" style={{ flexGrow: r.completed, background: SESSION_SERIES[0].color }} />
                  )}
                  {open > 0 && <span className="h-full rounded-full" style={{ flexGrow: open, background: VIZ_REST }} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ───────────────────────────── page ─────────────────────────────

export function AdminView({ initial }: { initial: AdminStats }) {
  const [stats, setStats] = React.useState(initial);
  const [periodKey, setPeriodKey] = React.useState<PeriodKey>("d7");
  const [refreshing, setRefreshing] = React.useState(false);
  const period = stats.periods[periodKey];
  const days = stats.days.slice(-period.days);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const res = await api<{ stats: AdminStats }>("/api/admin/stats");
      setStats(res.stats);
    } catch {
      toast.error("Couldn't refresh the numbers. Try again in a moment.");
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="pm-viz flex flex-col gap-10 sm:gap-12">
      <TimeZoneSync />
      <PageHeader
        eyebrow="Owner only"
        title="Admin"
        description="How ProctorMind is being used across every account."
        actions={
          <>
            <span className="text-caption text-fg-subtle" suppressHydrationWarning>
              Updated {timeIn(stats.at, stats.tz)}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void refresh()} loading={refreshing}>
              {!refreshing && <RefreshCw aria-hidden />}
              Refresh
            </Button>
          </>
        }
      />

      <div
        className={cn("flex flex-col gap-10 transition-opacity duration-200 sm:gap-12", refreshing && "opacity-60")}
        aria-busy={refreshing || undefined}
      >
        <section aria-labelledby="admin-system">
          <SectionTitle id="admin-system">System</SectionTitle>
          <SystemCard system={stats.system} />
        </section>

        <section aria-labelledby="admin-limits">
          <SectionTitle
            id="admin-limits"
            aside={<span suppressHydrationWarning>Whole server · counted since {timeIn(stats.serverSince, stats.tz, true)}</span>}
          >
            Today&apos;s limits
          </SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {stats.limits.map((l) => (
              <LimitCard key={l.key} limit={l} now={stats.at} />
            ))}
          </div>
          <p className="mt-3 text-caption text-pretty text-fg-subtle">
            These caps are kept in memory: they start again when the server restarts, and each one runs for 24 hours
            from its first use.
          </p>
        </section>

        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented<PeriodKey>
              aria-label="Period"
              value={periodKey}
              onChange={setPeriodKey}
              options={[
                { value: "d7", label: "Last 7 days" },
                { value: "d30", label: "Last 30 days" },
              ]}
            />
            <span className="text-caption text-fg-subtle">Days in {stats.tz.replace(/_/g, " ")}</span>
          </div>

          <section aria-label="Activity">
            <StatGrid period={period} users={stats.users} />
          </section>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <section aria-labelledby="admin-sessions">
              <SectionTitle id="admin-sessions">Sessions per day</SectionTitle>
              <Card className="p-4 sm:p-5">
                <SessionsChart days={days} />
              </Card>
            </section>
            <section aria-labelledby="admin-signups">
              <SectionTitle id="admin-signups">Sign-ups per day</SectionTitle>
              <Card className="p-4 sm:p-5">
                <SignupsChart days={days} />
              </Card>
            </section>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Breakdown id="admin-by-mode" title="By format" rows={period.byMode} labelOf={(m) => MODE_META[m]?.short ?? m} />
            <Breakdown id="admin-by-role" title="By role" rows={period.byRole} labelOf={(r) => rolePreset(r).label} />
          </div>
        </div>
      </div>
    </div>
  );
}
