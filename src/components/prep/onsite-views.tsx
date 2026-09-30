"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-title";
import { Select } from "@/components/ui/select";
import {
  ArrowRight,
  ChatCircleDots,
  Check,
  CodeXml,
  FileUser,
  FlagCheckered,
  Headphones,
  Target,
  TriangleAlert,
  Trophy,
  type IconType,
} from "@/components/icons";
import { api } from "@/lib/api";
import {
  VERDICT_LABELS,
  type OnsiteDebrief,
  type OnsiteLoopView,
  type OnsiteRound,
  type OnsiteRoundKind,
  type OnsiteSummary,
} from "@/lib/prep";
import { ROLE_PRESETS } from "@/lib/roles";
import type { RoleId } from "@/lib/types";
import { cn, formatDate } from "@/lib/utils";
import { VERDICT_TONE, formatMinutes } from "./format";

const ROUND_ICON: Record<OnsiteRoundKind, IconType> = {
  screen: Headphones,
  coding: CodeXml,
  domain: Target,
  "deep-dive": FileUser,
  behavioral: ChatCircleDots,
};

function roundLength(r: OnsiteRound): string {
  return r.durationMin ? formatMinutes(r.durationMin) : "About 20 min";
}

function totalMinutes(rounds: OnsiteRound[]): number {
  return rounds.reduce((s, r) => s + (r.durationMin || 20), 0);
}

const DECISION: Record<OnsiteDebrief["decision"], { label: string; tone: "success" | "warning" | "danger"; box: string }> = {
  hire: { label: "Likely hire", tone: "success", box: "border-success/30 bg-success-soft" },
  borderline: { label: "Borderline", tone: "warning", box: "border-warning/30 bg-warning-soft" },
  no_hire: { label: "Not yet", tone: "danger", box: "border-danger/30 bg-danger-soft" },
};

// ───────────────────────────── setup / hub ─────────────────────────────

export function OnsiteHub({
  defaultRole,
  previews,
  loops,
}: {
  defaultRole: RoleId;
  previews: Record<RoleId, OnsiteRound[]>;
  loops: OnsiteSummary[];
}) {
  const router = useRouter();
  const [roleId, setRoleId] = React.useState<RoleId>(defaultRole);
  const [starting, setStarting] = React.useState(false);
  const active = loops.find((l) => l.status === "active");
  const past = loops.filter((l) => l.status !== "active");
  const rounds = previews[roleId] ?? [];

  const start = async () => {
    setStarting(true);
    try {
      const { loop } = await api<{ loop: OnsiteLoopView }>("/api/prep/onsite", { method: "POST", body: { roleId } });
      router.push(`/onsite/${loop.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't set up the onsite");
      setStarting(false);
    }
  };

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow="Virtual onsite"
        title="Rehearse the whole day"
        description="The rounds of a real interview loop, one after another — then a panel-style debrief with a verdict per round and what to fix first."
      />

      {active && (
        <Card className="flex flex-col gap-4 border-accent/30 p-5 sm:flex-row sm:items-center sm:p-6">
          <div className="min-w-0 flex-1">
            <p className="text-caption font-medium text-accent">In progress</p>
            <p className="mt-0.5 text-body-lg font-semibold text-fg">{active.targetRole} loop</p>
            <p className="text-small text-fg-muted">
              {active.done} of {active.total} rounds done · started {formatDate(active.createdAt, { month: "short", day: "numeric" })}
            </p>
          </div>
          <Button asChild>
            <Link href={`/onsite/${active.id}`}>
              Continue
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </Card>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <Card className="p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <Field label="Role" className="sm:w-72">
              <Select
                aria-label="Role"
                value={roleId}
                onValueChange={setRoleId}
                options={ROLE_PRESETS.map((p) => ({ value: p.id, label: p.label, description: p.blurb }))}
              />
            </Field>
            <p className="text-small text-fg-subtle">
              {rounds.length} rounds · about {formatMinutes(totalMinutes(rounds))}
            </p>
          </div>
          <ol className="mt-6 flex flex-col">
            {rounds.map((r, i) => {
              const Icon = ROUND_ICON[r.kind];
              return (
                <li key={r.key} className="relative flex gap-4 pb-6 last:pb-0">
                  {i < rounds.length - 1 && <span aria-hidden className="absolute top-10 bottom-0 left-[19px] w-px bg-line" />}
                  <span className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-fg-muted">
                    <Icon className="size-4.5" aria-hidden />
                  </span>
                  <div className="min-w-0 pt-1">
                    <p className="text-body font-medium text-fg">
                      {r.label} <span className="font-normal text-fg-subtle">· {roundLength(r)}</span>
                    </p>
                    <p className="mt-0.5 text-small text-pretty text-fg-muted">{r.blurb}</p>
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="mt-6 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center">
            <p className="flex-1 text-small text-fg-muted">Take the rounds in one sitting or across a few days — the debrief waits for you.</p>
            <Button loading={starting} onClick={() => void start()}>
              {active ? "Start a new loop" : "Start the onsite"}
              <ArrowRight aria-hidden />
            </Button>
          </div>
        </Card>

        <section aria-labelledby="past-title">
          <h2 id="past-title" className="mb-3 text-body-lg font-semibold tracking-[-0.01em] text-fg">
            Past loops
          </h2>
          {past.length ? (
            <Card className="divide-y divide-line px-5 py-1">
              {past.map((l) => (
                <Link key={l.id} href={`/onsite/${l.id}`} className="flex items-center gap-3 py-3 hover:opacity-80">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body font-medium text-fg">{l.targetRole}</p>
                    <p className="text-caption text-fg-subtle">
                      {formatDate(l.createdAt, { month: "short", day: "numeric" })} · {l.done} of {l.total} rounds
                    </p>
                  </div>
                  {l.decision ? <Badge tone={DECISION[l.decision].tone}>{DECISION[l.decision].label}</Badge> : <Badge tone="neutral">Stopped</Badge>}
                </Link>
              ))}
            </Card>
          ) : (
            <Card className="px-5 py-8 text-center">
              <p className="text-body font-medium text-fg">No loops yet</p>
              <p className="mt-1 text-small text-pretty text-fg-muted">Best done a few days before the real thing, once your practice is in good shape.</p>
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}

// ───────────────────────────── one loop ─────────────────────────────

function RoundRow({ round, index, isNext, busy, onStart }: { round: OnsiteRound; index: number; isNext: boolean; busy: boolean; onStart: () => void }) {
  const Icon = ROUND_ICON[round.kind];
  const done = round.status === "completed";
  return (
    <li className={cn("flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center", isNext ? "border-accent/40 bg-accent-soft/40" : "border-line bg-surface")}>
      <div className="flex min-w-0 flex-1 gap-4">
        <span
          className={cn(
            "inline-flex size-10 shrink-0 items-center justify-center rounded-2xl",
            done ? "bg-success-soft text-success-fg" : isNext ? "bg-accent-soft text-accent" : "bg-surface-2 text-fg-muted",
          )}
        >
          {done ? <Check className="size-5" aria-hidden /> : <Icon className="size-4.5" aria-hidden />}
        </span>
        <div className="min-w-0">
          <p className="text-caption text-fg-subtle">Round {index + 1}</p>
          <p className="text-body-lg font-semibold tracking-[-0.01em] text-fg">
            {round.label} <span className="text-small font-normal text-fg-subtle">· {roundLength(round)}</span>
          </p>
          <p className="mt-0.5 text-small text-pretty text-fg-muted">{round.blurb}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:justify-end">
        {done && (
          <>
            {round.verdict && <Badge tone={VERDICT_TONE[round.verdict]}>{VERDICT_LABELS[round.verdict]}</Badge>}
            {round.score != null && <span className="text-body font-semibold text-fg tabular-nums">{round.score}</span>}
            {round.interviewId && (
              <Button asChild size="sm" variant="ghost">
                <Link href={`/report/${round.interviewId}`}>Report</Link>
              </Button>
            )}
          </>
        )}
        {round.status === "skipped" && <Badge tone="neutral">Skipped</Badge>}
        {round.status === "active" && (
          <Button size="sm" loading={busy} onClick={onStart}>
            Resume
            <ArrowRight aria-hidden />
          </Button>
        )}
        {round.status === "pending" && (
          <Button size="sm" variant={isNext ? "primary" : "secondary"} loading={busy} onClick={onStart}>
            Start
            <ArrowRight aria-hidden />
          </Button>
        )}
      </div>
    </li>
  );
}

function DebriefCard({ debrief }: { debrief: OnsiteDebrief }) {
  const d = DECISION[debrief.decision];
  return (
    <section aria-labelledby="debrief-title" className="flex flex-col gap-4">
      <div className={cn("rounded-3xl border p-6 sm:p-7", d.box)}>
        <div className="flex items-center gap-2">
          <Trophy className="size-4 text-fg-muted" aria-hidden />
          <p id="debrief-title" className="text-small font-semibold text-fg-muted">
            Panel debrief
          </p>
          <Badge tone={d.tone} className="ml-auto">
            {d.label}
          </Badge>
        </div>
        <p className="mt-3 text-title font-semibold tracking-[-0.025em] text-balance text-fg">{debrief.headline}</p>
        <p className="mt-2 text-body text-pretty text-fg-muted">{debrief.summary}</p>
      </div>

      <Card className="divide-y divide-line px-5 py-1">
        {debrief.rounds.map((r) => (
          <div key={r.key} className="flex flex-col gap-1.5 py-3.5 sm:flex-row sm:items-start sm:gap-4">
            <div className="flex items-center gap-2 sm:w-56 sm:shrink-0">
              <p className="text-body font-medium text-fg">{r.label}</p>
              {r.verdict ? <Badge tone={VERDICT_TONE[r.verdict]}>{VERDICT_LABELS[r.verdict]}</Badge> : <Badge tone="neutral">Not taken</Badge>}
            </div>
            <ul className="flex min-w-0 flex-1 flex-col gap-1">
              {r.signals.map((s, i) => (
                <li key={i} className="text-small text-pretty text-fg-muted">
                  {s}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {[
          { title: "What worked", items: debrief.strengths, icon: Check, tone: "text-success" },
          { title: "What held you back", items: debrief.risks, icon: TriangleAlert, tone: "text-warning-fg" },
          { title: "Fix first", items: debrief.fixFirst, icon: FlagCheckered, tone: "text-accent" },
        ].map((col) => (
          <Card key={col.title} className="p-5">
            <p className="flex items-center gap-2 text-small font-semibold text-fg">
              <col.icon className={cn("size-4", col.tone)} aria-hidden />
              {col.title}
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {col.items.length ? (
                col.items.map((s, i) => (
                  <li key={i} className="text-small text-pretty text-fg-muted">
                    {s}
                  </li>
                ))
              ) : (
                <li className="text-small text-fg-subtle">—</li>
              )}
            </ul>
          </Card>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href="/plan">
            Work on it in your plan
            <ArrowRight aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/onsite">Start another loop</Link>
        </Button>
      </div>
    </section>
  );
}

export function OnsiteLoop({ loop }: { loop: OnsiteLoopView }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [finishing, setFinishing] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const done = loop.rounds.filter((r) => r.status === "completed").length;
  const pending = loop.rounds.filter((r) => r.status === "pending").length;
  const inProgress = loop.rounds.some((r) => r.status === "active");
  const canFinish = loop.status === "active" && done > 0 && !inProgress;

  const start = async (key: string) => {
    setBusy(key);
    try {
      const { interviewId } = await api<{ interviewId: string }>(`/api/prep/onsite/${loop.id}/start`, { method: "POST", body: { round: key } });
      router.push(`/interview/${interviewId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start the round");
      setBusy(null);
    }
  };

  const finish = async () => {
    setFinishing(true);
    try {
      await api(`/api/prep/onsite/${loop.id}/finish`, { method: "POST" });
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't write the debrief");
    } finally {
      setFinishing(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Virtual onsite"
        title={`${loop.targetRole} loop`}
        description={
          loop.status === "active"
            ? `${done} of ${loop.rounds.length} rounds done · about ${formatMinutes(totalMinutes(loop.rounds.filter((r) => r.status === "pending" || r.status === "active")))} to go`
            : loop.status === "completed"
              ? `Finished ${loop.completedAt ? formatDate(loop.completedAt, { month: "short", day: "numeric" }) : ""}`
              : "Stopped before any round was finished"
        }
        actions={
          canFinish ? (
            <Button variant={pending ? "secondary" : "primary"} loading={finishing} onClick={() => (pending ? setConfirm(true) : void finish())}>
              {pending ? "Finish early" : "Get your debrief"}
            </Button>
          ) : undefined
        }
      />

      {loop.debrief && <DebriefCard debrief={loop.debrief} />}

      <section aria-label="Rounds">
        <ol className="flex flex-col gap-3">
          {loop.rounds.map((r, i) => (
            <RoundRow
              key={r.key}
              round={r}
              index={i}
              isNext={loop.next === r.key}
              busy={busy === r.key}
              onStart={() => void start(r.key)}
            />
          ))}
        </ol>
        {loop.status === "active" && !inProgress && pending > 0 && (
          <p className="mt-4 text-small text-fg-subtle">Each round opens in the interview room. When you finish one, come back here for the next.</p>
        )}
      </section>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent
          title="Finish the loop now?"
          description={`${pending} round${pending === 1 ? "" : "s"} you haven't taken will count as skipped — the debrief will be based on what you've done.`}
        >
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Keep going
            </Button>
            <Button
              onClick={() => {
                setConfirm(false);
                void finish();
              }}
            >
              Finish and debrief
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
