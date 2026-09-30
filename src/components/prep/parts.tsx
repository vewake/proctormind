"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  Books,
  ChatCircleDots,
  CircleCheck,
  CircleDashed,
  ClipboardList,
  Code2,
  Flag,
  ListChecks,
  RotateCcw,
  Target,
  TrendingUp,
  Users,
  type IconType,
} from "@/components/icons";
import { api } from "@/lib/api";
import type { PlanTask, PlanTaskKind, ReviewCard, TopicMastery } from "@/lib/prep";
import type { ItemKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { STATUS_META, formatMinutes } from "./format";

export const TASK_ICON: Record<PlanTaskKind, IconType> = {
  practice: Target,
  review: RotateCcw,
  mock: ClipboardList,
  behavioral: ChatCircleDots,
  stories: Books,
  onsite: Users,
  rest: Flag,
};

export const KIND_ICON: Record<ItemKind, IconType> = { coding: Code2, mcq: ListChecks, conceptual: ChatCircleDots };

/** Circular readiness gauge (0..100). */
export function ReadinessRing({ value, size = 120, label }: { value: number; size?: number; label?: string }) {
  const stroke = Math.max(6, Math.round(size / 14));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const tone = v >= 75 ? "var(--success)" : v >= 50 ? "var(--accent)" : "var(--warning)";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-title font-semibold tracking-[-0.03em] text-fg tabular-nums">{Math.round(v)}%</span>
        {label && <span className="text-micro text-fg-subtle">{label}</span>}
      </div>
    </div>
  );
}

/** One plan task: tick box, title, detail, time and a Start link. */
export function TaskRow({ task, compact = false }: { task: PlanTask; compact?: boolean }) {
  const router = useRouter();
  // optimistic tick; once the refreshed task arrives (task.done changes) the server value wins again
  const [override, setOverride] = React.useState<{ from: boolean; value: boolean } | null>(null);
  const done = override && override.from === task.done ? override.value : task.done;
  const [busy, setBusy] = React.useState(false);
  const Icon = TASK_ICON[task.kind];

  const toggle = async () => {
    if (task.auto) {
      toast("Already counted — we saw you do this today.");
      return;
    }
    const next = !done;
    setOverride({ from: task.done, value: next });
    setBusy(true);
    try {
      await api("/api/prep/plan/tasks", { method: "POST", body: { taskId: task.id, done: next } });
      router.refresh();
    } catch (err) {
      setOverride(null);
      toast.error(err instanceof Error ? err.message : "Couldn't update the task");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={cn("group flex items-start gap-3", compact ? "py-2.5" : "py-3.5")}>
      <button
        type="button"
        onClick={toggle}
        disabled={busy || task.kind === "rest"}
        aria-pressed={done}
        aria-label={done ? `Mark “${task.title}” as not done` : `Mark “${task.title}” as done`}
        className="mt-0.5 shrink-0 cursor-pointer rounded-full text-fg-subtle transition-colors hover:text-accent disabled:cursor-default"
      >
        {done ? <CircleCheck weight="fill" className="size-5 text-success" /> : <CircleDashed className="size-5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
          <p className={cn("text-body font-medium text-fg", done && "text-fg-muted line-through decoration-fg-subtle/50")}>{task.title}</p>
          {task.minutes > 0 && <span className="text-caption text-fg-subtle tabular-nums">{formatMinutes(task.minutes)}</span>}
        </div>
        {!compact && <p className="mt-0.5 text-small text-pretty text-fg-muted">{task.detail}</p>}
      </div>
      {task.href && !done && (
        <Button asChild size="sm" variant={compact ? "ghost" : "secondary"} className="shrink-0">
          <Link href={task.href}>
            Start
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      )}
    </li>
  );
}

/** Topic mastery row: label, level bar, status, and a practice link. */
export function MasteryRow({ topic }: { topic: TopicMastery }) {
  const meta = STATUS_META[topic.status];
  const pct = Math.round(topic.level * 100);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <p className="flex min-w-0 items-center gap-1.5 text-body font-medium text-fg" title={topic.label}>
          <span className="truncate">{topic.label}</span>
          {topic.trend === "up" && <TrendingUp className="size-3.5 shrink-0 text-success" aria-label="improving" />}
        </p>
        <p className="text-caption text-fg-subtle">
          {topic.attempts ? `${topic.solved} of ${topic.attempts} solved` : topic.group}
        </p>
      </div>
      <div className="order-3 col-span-2 flex items-center gap-3 sm:order-none sm:col-span-1">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${topic.label} readiness`}>
          <div className={cn("h-full rounded-full transition-[width] duration-500", topic.attempts ? meta.bar : "bg-line-strong")} style={{ width: topic.attempts ? `${Math.max(4, pct)}%` : "0%" }} />
        </div>
        <span className="w-9 text-right text-caption text-fg-muted tabular-nums">{topic.attempts ? `${pct}%` : "—"}</span>
      </div>
      <div className="flex items-center gap-2">
        <Badge tone={meta.tone} className="hidden sm:inline-flex">
          {meta.label}
        </Badge>
        <Button asChild size="sm" variant="ghost">
          <Link href={topic.practiceHref} aria-label={`Practice ${topic.label}`}>
            Practice
          </Link>
        </Button>
      </div>
    </li>
  );
}

const REASON: Record<ReviewCard["reason"], string> = { skipped: "Skipped", wrong: "Missed", partial: "Partly right" };

export function ReviewRow({ card }: { card: ReviewCard }) {
  const Icon = KIND_ICON[card.kind];
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-fg-muted">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-medium text-fg">{card.title}</p>
        <p className="text-caption text-fg-subtle">
          {REASON[card.reason]}
          {card.topicLabel ? ` · ${card.topicLabel}` : ""}
          {card.reps > 0 ? ` · reviewed ${card.reps}×` : ""}
        </p>
      </div>
      <Button asChild size="sm" variant="secondary" className="shrink-0">
        <Link href={`/review/${card.itemId}`}>Review</Link>
      </Button>
    </li>
  );
}
